#include "canvas.h"

#include <stdlib.h>
#include <string.h>

#include "json.h"
#include "text.h"

const char* const PEN_NAMES[PEN_COLOUR_COUNT] = {
    "yellow", "orange", "pink", "red", "indigo", "purple",
    "raspberry", "navy", "blue", "sky", "green", "lime",
    "ink", "charcoal", "grey", "silver",
    "white",
};
const unsigned PEN_RGB[PEN_COLOUR_COUNT] = {
    0xffc20e, 0xf7630c, 0xf50057, 0xe81123, 0x5c2d91, 0xb4009e,
    0xcc0066, 0x00539c, 0x009fdb, 0x33ccff, 0x008a3b, 0x66cc00,
    0x1a1816, 0x373737, 0x848e94, 0xe3e3e3,
    0xffffff,
};

#define LIMIT_COORDINATE 1000000.0
#define MAX_TOKENS 2000000

typedef struct {
    const Json* json;
    int points_left;
    bool partial;
} Reader;

static int pen_colour(const Json* json, int i) {
    char name[16];
    if (!json_string(json, i, name, sizeof name)) return PEN_INK;
    for (int k = 0; k < PEN_COLOUR_COUNT; k++) {
        if (strcmp(PEN_NAMES[k], name) == 0) return k;
    }
    return PEN_INK;
}

static bool number(const Json* json, int i, float* out) {
    double value;
    if (!json_number(json, i, &value) || value != value || value > LIMIT_COORDINATE || value < -LIMIT_COORDINATE) return false;
    *out = (float)value;
    return true;
}

static bool field(const Json* json, int object, const char* key, float* out) {
    return number(json, json_get(json, object, key), out);
}

// Reads a list of [x, y, pressure] points, in order, without looking each one up from the start.
static bool read_points(Reader* r, int array, Item* item) {
    const Json* json = r->json;
    if (array < 0 || json->tokens[array].type != JSMN_ARRAY) return false;
    int count = json->tokens[array].size;
    if (count <= 0 || count > r->points_left) return false;
    item->points = malloc((size_t)count * sizeof *item->points);
    if (!item->points) return false;
    int i = array + 1;
    for (int n = 0; n < count; n++) {
        Point* point = &item->points[n];
        if (i >= json->count || json->tokens[i].type != JSMN_ARRAY || json->tokens[i].size < 2 ||
            !number(json, i + 1, &point->x) || !number(json, i + 2, &point->y)) {
            free(item->points);
            item->points = NULL;
            return false;
        }
        point->pressure = 0.5f;
        if (json->tokens[i].size >= 3) number(json, i + 3, &point->pressure);
        if (point->pressure < 0) point->pressure = 0;
        if (point->pressure > 1) point->pressure = 1;
        i = json_skip(json, i);
    }
    item->count = count;
    r->points_left -= count;
    return true;
}

static bool corner(const Json* json, int array, float* x, float* y) {
    return json_at(json, array, 0) >= 0 && number(json, json_at(json, array, 0), x) && number(json, json_at(json, array, 1), y);
}

static bool read_item(Reader* r, int object, Item* item) {
    const Json* json = r->json;
    memset(item, 0, sizeof *item);
    if (object < 0 || json->tokens[object].type != JSMN_OBJECT) return false;
    int tool = json_get(json, object, "tool");
    item->colour = pen_colour(json, json_get(json, object, "color"));
    item->width = 4;
    field(json, object, "width", &item->width);
    if (item->width <= 0 || item->width > 100) item->width = 4;
    if (json_is(json, tool, "note")) {
        item->kind = ITEM_NOTE;
        if (!field(json, object, "x", &item->x) || !field(json, object, "y", &item->y) || !field(json, object, "w", &item->w) || !field(json, object, "h", &item->h)) return false;
        char words[2048] = "";
        json_string(json, json_get(json, object, "text"), words, sizeof words);
        item->text = strdup(words);
        return item->text != NULL;
    }
    if (json_is(json, tool, "shape")) {
        item->kind = ITEM_SHAPE;
        int kind = json_get(json, object, "kind");
        item->shape = json_is(json, kind, "arrow") ? SHAPE_ARROW : json_is(json, kind, "rect") ? SHAPE_RECT : json_is(json, kind, "ellipse") ? SHAPE_ELLIPSE : SHAPE_LINE;
        return corner(json, json_get(json, object, "a"), &item->ax, &item->ay) && corner(json, json_get(json, object, "b"), &item->bx, &item->by);
    }
    item->kind = json_is(json, tool, "highlighter") ? ITEM_HIGHLIGHTER : ITEM_PEN;
    return read_points(r, json_get(json, object, "points"), item);
}

// The box around an item, so drawing can skip items that are off screen.
static void set_bounds(Item* item) {
    float x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    if (item->kind == ITEM_NOTE) {
        x0 = item->x; y0 = item->y; x1 = item->x + item->w; y1 = item->y + item->h;
    } else if (item->kind == ITEM_SHAPE) {
        x0 = item->ax < item->bx ? item->ax : item->bx; x1 = item->ax < item->bx ? item->bx : item->ax;
        y0 = item->ay < item->by ? item->ay : item->by; y1 = item->ay < item->by ? item->by : item->ay;
        float head = 10.0f + item->width * 2;  // an arrow's head reaches past its end
        x0 -= head; y0 -= head; x1 += head; y1 += head;
    } else if (item->count > 0) {
        x0 = x1 = item->points[0].x;
        y0 = y1 = item->points[0].y;
        for (int i = 1; i < item->count; i++) {
            const Point* p = &item->points[i];
            if (p->x < x0) x0 = p->x;
            if (p->x > x1) x1 = p->x;
            if (p->y < y0) y0 = p->y;
            if (p->y > y1) y1 = p->y;
        }
    }
    item->left = x0; item->top = y0; item->right = x1; item->bottom = y1;
}

static void free_items(ItemList* list) {
    for (int i = 0; i < list->count; i++) {
        free(list->items[i].points);
        free(list->items[i].text);
    }
    free(list->items);
    memset(list, 0, sizeof *list);
}

// Reads every item of an array; one that cannot be read is left out and the drawing marked partial.
static void read_items(Reader* r, int array, ItemList* list) {
    const Json* json = r->json;
    memset(list, 0, sizeof *list);
    if (array < 0 || json->tokens[array].type != JSMN_ARRAY || json->tokens[array].size == 0) return;
    int count = json->tokens[array].size;
    list->items = calloc((size_t)count, sizeof *list->items);
    if (!list->items) { r->partial = true; return; }
    int i = array + 1;
    for (int n = 0; n < count && i < json->count; n++) {
        if (read_item(r, i, &list->items[list->count])) set_bounds(&list->items[list->count++]);
        else {
            free(list->items[list->count].points);
            free(list->items[list->count].text);
            r->partial = true;
        }
        i = json_skip(json, i);
    }
}

static bool read_box(const Json* json, int object, Box* box) {
    memset(box, 0, sizeof *box);
    if (object < 0 || json->tokens[object].type != JSMN_OBJECT) return false;
    if (!json_string(json, json_get(json, object, "id"), box->id, sizeof box->id)) return false;
    return field(json, object, "x", &box->x) && field(json, object, "y", &box->y) && field(json, object, "w", &box->w) && field(json, object, "h", &box->h) && box->w > 0 && box->h > 0;
}

static void read_frames(Reader* r, int array, Drawing* drawing) {
    const Json* json = r->json;
    if (array < 0 || json->tokens[array].type != JSMN_ARRAY || json->tokens[array].size == 0) return;
    int count = json->tokens[array].size;
    drawing->frames = calloc((size_t)count, sizeof *drawing->frames);
    if (!drawing->frames) { r->partial = true; return; }
    int i = array + 1;
    for (int n = 0; n < count && i < json->count; n++) {
        if (read_box(json, i, &drawing->frames[drawing->frame_count])) drawing->frame_count++;
        else r->partial = true;
        i = json_skip(json, i);
    }
}

static void read_animation(Reader* r, int object, Animation* animation) {
    const Json* json = r->json;
    read_items(r, json_get(json, object, "background"), &animation->background);
    int steps = json_get(json, object, "steps");
    if (steps < 0 || json->tokens[steps].type != JSMN_ARRAY || json->tokens[steps].size == 0) return;
    int count = json->tokens[steps].size;
    animation->steps = calloc((size_t)count, sizeof *animation->steps);
    if (!animation->steps) { r->partial = true; return; }
    int i = steps + 1;
    for (int n = 0; n < count && i < json->count; n++) {
        Step* step = &animation->steps[animation->step_count++];
        json_string(json, json_get(json, i, "title"), step->title, sizeof step->title);
        char words[1100] = "";
        json_string(json, json_get(json, i, "text"), words, sizeof words);
        step->text = strdup(words);
        read_items(r, json_get(json, i, "items"), &step->items);
        i = json_skip(json, i);
    }
}

static void read_animations(Reader* r, int array, Drawing* drawing) {
    const Json* json = r->json;
    if (array < 0 || json->tokens[array].type != JSMN_ARRAY || json->tokens[array].size == 0) return;
    int count = json->tokens[array].size;
    drawing->animations = calloc((size_t)count, sizeof *drawing->animations);
    if (!drawing->animations) { r->partial = true; return; }
    int i = array + 1;
    for (int n = 0; n < count && i < json->count; n++) {
        Animation* animation = &drawing->animations[drawing->animation_count];
        if (read_box(json, i, &animation->box)) {
            read_animation(r, i, animation);
            drawing->animation_count++;
        } else {
            r->partial = true;
        }
        i = json_skip(json, i);
    }
}

bool canvas_parse(const char* text, size_t length, Drawing* drawing) {
    memset(drawing, 0, sizeof *drawing);
    if (length > CANVAS_FILE_LIMIT) return false;
    Json json;
    if (!json_parse(&json, text, length, MAX_TOKENS)) return false;
    if (json.tokens[0].type != JSMN_OBJECT) {
        json_free(&json);
        return false;
    }
    Reader r = {&json, CANVAS_MAX_POINTS, false};
    int items = json_get(&json, 0, "items");
    if (items < 0) items = json_get(&json, 0, "strokes");  // format 1
    read_items(&r, items, &drawing->items);
    read_frames(&r, json_get(&json, 0, "frames"), drawing);
    read_animations(&r, json_get(&json, 0, "animations"), drawing);
    drawing->partial = r.partial;
    json_free(&json);
    return true;
}

void canvas_free(Drawing* drawing) {
    free_items(&drawing->items);
    free(drawing->frames);
    for (int a = 0; a < drawing->animation_count; a++) {
        Animation* animation = &drawing->animations[a];
        free_items(&animation->background);
        for (int s = 0; s < animation->step_count; s++) {
            free(animation->steps[s].text);
            free_items(&animation->steps[s].items);
        }
        free(animation->steps);
    }
    free(drawing->animations);
    memset(drawing, 0, sizeof *drawing);
}

const Box* canvas_frame(const Drawing* drawing, const char* id) {
    for (int i = 0; i < drawing->frame_count; i++) {
        if (strcmp(drawing->frames[i].id, id) == 0) return &drawing->frames[i];
    }
    return NULL;
}

const Animation* canvas_animation(const Drawing* drawing, const char* id) {
    for (int i = 0; i < drawing->animation_count; i++) {
        if (strcmp(drawing->animations[i].box.id, id) == 0) return &drawing->animations[i];
    }
    return NULL;
}

static void grow(float x, float y, float* x0, float* y0, float* x1, float* y1, bool* any) {
    if (!*any || x < *x0) *x0 = x;
    if (!*any || y < *y0) *y0 = y;
    if (!*any || x > *x1) *x1 = x;
    if (!*any || y > *y1) *y1 = y;
    *any = true;
}

bool canvas_bounds(const Drawing* drawing, float* x0, float* y0, float* x1, float* y1) {
    bool any = false;
    for (int i = 0; i < drawing->items.count; i++) {
        const Item* item = &drawing->items.items[i];
        if (item->kind == ITEM_SHAPE) {
            grow(item->ax, item->ay, x0, y0, x1, y1, &any);
            grow(item->bx, item->by, x0, y0, x1, y1, &any);
        } else if (item->kind == ITEM_NOTE) {
            grow(item->x, item->y, x0, y0, x1, y1, &any);
            grow(item->x + item->w, item->y + item->h, x0, y0, x1, y1, &any);
        } else {
            for (int p = 0; p < item->count; p++) grow(item->points[p].x, item->points[p].y, x0, y0, x1, y1, &any);
        }
    }
    return any;
}
