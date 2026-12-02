// Reading a page's drawing (its `.canvas.json` file, format 1 to 7, web/canvasrules.js) so the 3DS
// can show it: pen and highlighter lines, shapes, sticky notes, the regions that drawing blocks in
// the text show, and animations. The 3DS only reads drawings; it never writes them. Something it
// does not understand is left out of the picture, never changed in the file.
#ifndef SCALENOTE_CANVAS_H
#define SCALENOTE_CANVAS_H

#include <stdbool.h>
#include <stddef.h>

#define CANVAS_FILE_LIMIT (4 * 1024 * 1024)
#define CANVAS_MAX_POINTS 400000
#define CANVAS_ID 17

// The pen colours, in the order of web/canvasrules.js PEN_COLOURS. "ink" follows the theme.
#define PEN_COLOUR_COUNT 16
#define PEN_INK 12
extern const char* const PEN_NAMES[PEN_COLOUR_COUNT];
extern const unsigned PEN_RGB[PEN_COLOUR_COUNT];  // 0xRRGGBB; ink is the light theme's text

typedef enum { ITEM_PEN, ITEM_HIGHLIGHTER, ITEM_SHAPE, ITEM_NOTE } ItemKind;
typedef enum { SHAPE_LINE, SHAPE_ARROW, SHAPE_RECT, SHAPE_ELLIPSE } ShapeKind;

typedef struct {
    float x, y, pressure;
} Point;

typedef struct {
    ItemKind kind;
    ShapeKind shape;
    int colour;
    float width;
    Point* points;  // pen and highlighter
    int count;
    float ax, ay, bx, by;  // a shape's two corners
    float x, y, w, h;      // a note's box
    char* text;            // a note's words
    float left, top, right, bottom;  // the box around all of it, on the sheet
} Item;

typedef struct {
    Item* items;
    int count;
} ItemList;

typedef struct {
    char id[CANVAS_ID];
    float x, y, w, h;
} Box;

typedef struct {
    char title[128];
    char* text;
    ItemList items;  // places are from the animation's top-left corner
} Step;

typedef struct {
    Box box;
    ItemList background;
    Step* steps;
    int step_count;
} Animation;

typedef struct {
    ItemList items;
    Box* frames;
    int frame_count;
    Animation* animations;
    int animation_count;
    bool partial;  // some of it could not be read
} Drawing;

// Reads the text of a drawing file. False when it is not a drawing at all (or no memory).
bool canvas_parse(const char* text, size_t length, Drawing* drawing);
void canvas_free(Drawing* drawing);

const Box* canvas_frame(const Drawing* drawing, const char* id);
const Animation* canvas_animation(const Drawing* drawing, const char* id);
// The box around everything drawn on the sheet (not in animations). False when it is empty.
bool canvas_bounds(const Drawing* drawing, float* x0, float* y0, float* x1, float* y1);

#endif
