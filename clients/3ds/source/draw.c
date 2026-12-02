// Draws the items of a drawing. Lines are cut to the view's box in software (Liang-Barsky), so a
// drawing region in the text never paints over the words around it.
#include "draw.h"

#include <math.h>
#include <string.h>

#define HIGHLIGHT_FACTOR 4.0f  // web/canvasrules.js
#define HIGHLIGHT_ALPHA 0x59   // 0.35, web/canvaspaint.js
#define NOTE_ALPHA 0x38        // 0.22

static int budget = 0;

void draw_budget_reset(int pieces) {
    budget = pieces;
}

static u32 colour_of(int colour, const View* view, unsigned alpha) {
    if (colour == PEN_INK) return (view->ink & 0x00FFFFFF) | ((u32)alpha << 24);
    unsigned rgb = PEN_RGB[colour >= 0 && colour < PEN_COLOUR_COUNT ? colour : PEN_INK];
    return C2D_Color32((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff, alpha);
}

static float sx(const View* v, float x) { return v->screen_x + (x - v->sheet_x) * v->scale; }
static float sy(const View* v, float y) { return v->screen_y + (y - v->sheet_y) * v->scale; }

// Cuts the line (x0,y0)-(x1,y1) to the clip box. False when none of it is inside.
static bool cut(const View* v, float* x0, float* y0, float* x1, float* y1) {
    float t0 = 0, t1 = 1;
    float dx = *x1 - *x0, dy = *y1 - *y0;
    float p[4] = {-dx, dx, -dy, dy};
    float q[4] = {*x0 - v->clip_x0, v->clip_x1 - *x0, *y0 - v->clip_y0, v->clip_y1 - *y0};
    for (int i = 0; i < 4; i++) {
        if (p[i] == 0) {
            if (q[i] < 0) return false;
            continue;
        }
        float t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    float ax = *x0 + t0 * dx, ay = *y0 + t0 * dy;
    *x1 = *x0 + t1 * dx;
    *y1 = *y0 + t1 * dy;
    *x0 = ax;
    *y0 = ay;
    return true;
}

// Draws a line. A thick one runs half its width past both ends, so the pieces of a stroke
// overlap where it turns and leave no gaps. Round dots at the bends looked the same, but each one
// made the 3DS switch its drawing mode; thousands of switches in one frame overflowed the GPU's
// command list and crashed the app (0.7.10, zoomed in on a drawing).
static void line(const View* v, float x0, float y0, float x1, float y1, float width, u32 colour) {
    if (budget <= 0) return;
    if (width < 1.0f) width = 1.0f;
    if (width >= 3.0f) {
        float dx = x1 - x0, dy = y1 - y0, length = sqrtf(dx * dx + dy * dy);
        if (length > 0.01f) {
            float ex = dx / length * width / 2, ey = dy / length * width / 2;
            x0 -= ex; y0 -= ey; x1 += ex; y1 += ey;
        }
    }
    if (!cut(v, &x0, &y0, &x1, &y1)) return;
    C2D_DrawLine(x0, y0, colour, x1, y1, colour, width, 0.0f);
    budget--;
}

// A dot made of triangles: the same drawing mode as lines, so no switch (see line above).
static void dot(const View* v, float x, float y, float radius, u32 colour) {
    if (budget < 5 || x < v->clip_x0 || x > v->clip_x1 || y < v->clip_y0 || y > v->clip_y1) return;
    float px = x + radius, py = y;
    for (int i = 1; i <= 8; i++) {
        float a = (float)i * (float)M_PI / 4.0f;
        float qx = x + radius * cosf(a), qy = y + radius * sinf(a);
        C2D_DrawTriangle(x, y, colour, px, py, colour, qx, qy, colour, 0.0f);
        px = qx;
        py = qy;
    }
    budget -= 5;  // 8 triangles use about as much room as 5 lines
}

static void stroke(const Item* item, const View* v) {
    bool highlighter = item->kind == ITEM_HIGHLIGHTER;
    u32 colour = colour_of(item->colour, v, highlighter ? HIGHLIGHT_ALPHA : 0xff);
    float base = item->width * (highlighter ? HIGHLIGHT_FACTOR : 1.0f) * v->scale;
    if (item->count == 1) {
        dot(v, sx(v, item->points[0].x), sy(v, item->points[0].y), base / 2 + 0.5f, colour);
        return;
    }
    float px = sx(v, item->points[0].x), py = sy(v, item->points[0].y);
    float pressure = item->points[0].pressure;
    for (int i = 1; i < item->count; i++) {
        float x = sx(v, item->points[i].x), y = sy(v, item->points[i].y);
        // Points closer than a pixel on this screen add nothing but cost.
        if (i < item->count - 1 && fabsf(x - px) < 1.0f && fabsf(y - py) < 1.0f) continue;
        // The pen gets wider with pressure (web/canvasrules.js widthAt); the highlighter does not.
        float p = (pressure + item->points[i].pressure) / 2;
        float width = highlighter ? base : base * (0.4f + 1.2f * p);
        line(v, px, py, x, y, width, colour);
        px = x;
        py = y;
        pressure = item->points[i].pressure;
    }
}

static void shape(const Item* item, const View* v) {
    u32 colour = colour_of(item->colour, v, 0xff);
    float width = item->width * v->scale;
    float ax = sx(v, item->ax), ay = sy(v, item->ay), bx = sx(v, item->bx), by = sy(v, item->by);
    switch (item->shape) {
        case SHAPE_RECT:
            line(v, ax, ay, bx, ay, width, colour);
            line(v, bx, ay, bx, by, width, colour);
            line(v, bx, by, ax, by, width, colour);
            line(v, ax, by, ax, ay, width, colour);
            break;
        case SHAPE_ELLIPSE: {
            float cx = (ax + bx) / 2, cy = (ay + by) / 2, rx = fabsf(bx - ax) / 2, ry = fabsf(by - ay) / 2;
            float lx = cx + rx, ly = cy;
            for (int i = 1; i <= 36; i++) {
                float a = (float)i * 2.0f * (float)M_PI / 36.0f;
                float x = cx + rx * cosf(a), y = cy + ry * sinf(a);
                line(v, lx, ly, x, y, width, colour);
                lx = x;
                ly = y;
            }
            break;
        }
        case SHAPE_ARROW: {
            line(v, ax, ay, bx, by, width, colour);
            float angle = atan2f(by - ay, bx - ax);
            float head = 10.0f * v->scale + width * 2;
            for (int side = -1; side <= 1; side += 2) {
                float a = angle + (float)M_PI + side * 0.45f;
                line(v, bx, by, bx + head * cosf(a), by + head * sinf(a), width, colour);
            }
            break;
        }
        case SHAPE_LINE:
            line(v, ax, ay, bx, by, width, colour);
            break;
    }
}

static void note(const Item* item, const View* v) {
    float x0 = sx(v, item->x), y0 = sy(v, item->y), x1 = sx(v, item->x + item->w), y1 = sy(v, item->y + item->h);
    // The fill only where it is inside the box.
    float fx0 = x0 > v->clip_x0 ? x0 : v->clip_x0, fy0 = y0 > v->clip_y0 ? y0 : v->clip_y0;
    float fx1 = x1 < v->clip_x1 ? x1 : v->clip_x1, fy1 = y1 < v->clip_y1 ? y1 : v->clip_y1;
    if (fx1 <= fx0 || fy1 <= fy0 || budget <= 0) return;
    C2D_DrawRectSolid(fx0, fy0, 0.0f, fx1 - fx0, fy1 - fy0, colour_of(item->colour, v, NOTE_ALPHA));
    budget--;
    u32 edge = colour_of(item->colour, v, 0xff);
    line(v, x0, y0, x1, y0, 1.5f, edge);
    line(v, x1, y0, x1, y1, 1.5f, edge);
    line(v, x1, y1, x0, y1, 1.5f, edge);
    line(v, x0, y1, x0, y0, 1.5f, edge);
    // The words, only when the whole note is in the box (words cannot be cut in half here).
    float size = 16.0f * v->scale / 30.0f;
    if (item->text && item->text[0] && x0 >= v->clip_x0 && x1 <= v->clip_x1 && y0 >= v->clip_y0 && y1 <= v->clip_y1 && size >= 0.25f && v->text_buffer) {
        C2D_Text text;
        if (C2D_TextParse(&text, v->text_buffer, item->text)) {
            C2D_TextOptimize(&text);
            float pad = 8.0f * v->scale;
            C2D_DrawText(&text, C2D_WithColor | C2D_WordWrap, x0 + pad, y0 + pad, 0.0f, size, size, v->ink, x1 - x0 - 2 * pad);
            budget--;
        }
    }
}

// True when an item's box, widened by its line width, is outside the view: then none of it is
// drawn and its points are not even looked at, so panning around a zoomed-in drawing stays light.
static bool off_screen(const Item* item, const View* v) {
    float margin = item->width * (item->kind == ITEM_HIGHLIGHTER ? HIGHLIGHT_FACTOR : 1.0f) * 1.6f * v->scale + 2.0f;
    return sx(v, item->right) + margin < v->clip_x0 || sx(v, item->left) - margin > v->clip_x1 ||
           sy(v, item->bottom) + margin < v->clip_y0 || sy(v, item->top) - margin > v->clip_y1;
}

void draw_items(const ItemList* items, const View* view) {
    // Highlighter first, so it sits behind the ink, as on the laptop.
    for (int pass = 0; pass < 2; pass++) {
        for (int i = 0; i < items->count && budget > 0; i++) {
            const Item* item = &items->items[i];
            bool behind = item->kind == ITEM_HIGHLIGHTER || item->kind == ITEM_NOTE;
            if ((pass == 0) != behind || off_screen(item, view)) continue;
            switch (item->kind) {
                case ITEM_PEN:
                case ITEM_HIGHLIGHTER: stroke(item, view); break;
                case ITEM_SHAPE: shape(item, view); break;
                case ITEM_NOTE: note(item, view); break;
            }
        }
    }
}
