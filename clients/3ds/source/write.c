#include "write.h"

#include <math.h>
#include <string.h>

const float WRITE_WIDTHS[WRITE_WIDTH_COUNT] = {1, 2, 4, 6, 8, 12};

bool write_open(Writing* w, const char* canvas_path) {
    memset(w, 0, sizeof *w);
    if (strlen(canvas_path) >= INK_PATH_MAX) return false;
    memcpy(w->path, canvas_path, strlen(canvas_path) + 1);
    if (!ink_load(canvas_path, &w->ink)) return false;
    w->tool = TOOL_PEN;
    w->colour = 8;  // blue, in PEN_NAMES
    w->width_index = 2;
    return true;
}

void write_close(Writing* w) {
    ink_free(&w->ink);
    w->stroking = w->erasing = false;
    w->stroke_count = 0;
}

float write_width(const Writing* w) {
    return WRITE_WIDTHS[w->width_index];
}

static void save(Writing* w) {
    w->failed = !ink_save(w->path, &w->ink);
}

// Ends the stroke being drawn and keeps it.
static void commit(Writing* w) {
    if (w->stroke_count > 0) {
        ItemKind kind = w->tool == TOOL_HIGHLIGHTER ? ITEM_HIGHLIGHTER : ITEM_PEN;
        // A stroke that does not fit the limits is dropped, never half kept.
        if (ink_add(&w->ink, kind, w->colour, write_width(w), w->stroke, w->stroke_count)) save(w);
        else w->failed = true;
    }
    w->stroke_count = 0;
    w->stroking = false;
}

static void erase(Writing* w, float px, float py) {
    if (ink_erase_at(&w->ink, w->x + px, w->y + py, WRITE_ERASER_RADIUS) > 0) w->erased = true;
}

void write_touch_down(Writing* w, float px, float py) {
    if (w->stroking || w->erasing) return;
    if (w->tool == TOOL_ERASER) {
        w->erasing = true;
        w->erased = false;
        erase(w, px, py);
        return;
    }
    w->stroking = true;
    w->failed = false;
    w->stroke[0] = (Point){w->x + px, w->y + py, 0.5f};
    w->stroke_count = 1;
}

void write_touch_move(Writing* w, float px, float py) {
    if (w->erasing) {
        erase(w, px, py);
        return;
    }
    if (!w->stroking) return;
    const Point* last = &w->stroke[w->stroke_count - 1];
    float x = w->x + px, y = w->y + py;
    if (hypotf(x - last->x, y - last->y) < WRITE_MIN_STEP) return;
    if (w->stroke_count == INK_MAX_POINTS_PER_STROKE) {
        // A very long stroke goes on as a new one from where the last ended.
        Point end = *last;
        commit(w);
        w->stroking = true;
        w->stroke[0] = end;
        w->stroke_count = 1;
    }
    w->stroke[w->stroke_count++] = (Point){x, y, 0.5f};
}

void write_touch_up(Writing* w) {
    if (w->erasing) {
        w->erasing = false;
        if (w->erased) save(w);
        w->erased = false;
        return;
    }
    if (w->stroking) commit(w);
}

void write_next_tool(Writing* w) {
    if (w->stroking || w->erasing) return;
    w->tool = (WriteTool)((w->tool + 1) % TOOL_COUNT);
}

void write_step_colour(Writing* w, int step) {
    if (w->stroking || w->erasing) return;
    w->colour = ((w->colour + step) % PEN_COLOUR_COUNT + PEN_COLOUR_COUNT) % PEN_COLOUR_COUNT;
}

void write_step_width(Writing* w, int step) {
    if (w->stroking || w->erasing) return;
    int next = w->width_index + step;
    if (next >= 0 && next < WRITE_WIDTH_COUNT) w->width_index = next;
}

void write_undo(Writing* w) {
    if (w->stroking || w->erasing) return;
    if (ink_undo(&w->ink)) save(w);
}

void write_pan(Writing* w, float dx, float dy) {
    if (w->stroking || w->erasing) return;
    w->x += dx;
    w->y += dy;
    // The sheet has room for the drawing format's coordinates and no more.
    const float limit = 900000.0f;
    if (w->x > limit) w->x = limit;
    if (w->x < -limit) w->x = -limit;
    if (w->y > limit) w->y = limit;
    if (w->y < -limit) w->y = -limit;
}

bool write_current(const Writing* w, Item* item) {
    if (!w->stroking || w->stroke_count == 0) return false;
    memset(item, 0, sizeof *item);
    item->kind = w->tool == TOOL_HIGHLIGHTER ? ITEM_HIGHLIGHTER : ITEM_PEN;
    item->colour = w->colour;
    item->width = write_width(w);
    item->points = (Point*)w->stroke;
    item->count = w->stroke_count;
    item->left = item->right = w->stroke[0].x;
    item->top = item->bottom = w->stroke[0].y;
    for (int i = 1; i < item->count; i++) {
        if (w->stroke[i].x < item->left) item->left = w->stroke[i].x;
        if (w->stroke[i].x > item->right) item->right = w->stroke[i].x;
        if (w->stroke[i].y < item->top) item->top = w->stroke[i].y;
        if (w->stroke[i].y > item->bottom) item->bottom = w->stroke[i].y;
    }
    return true;
}
