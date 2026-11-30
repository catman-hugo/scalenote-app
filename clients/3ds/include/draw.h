// Drawing a page's drawing (canvas.h) with citro2d: lines, shapes and sticky notes, placed and
// scaled to a box on the screen and cut to that box.
#ifndef SCALENOTE_DRAW_H
#define SCALENOTE_DRAW_H

#include <citro2d.h>

#include "canvas.h"

// Where a part of the sheet goes on the screen: sheet point (sheet_x, sheet_y) lands on screen
// point (screen_x, screen_y), and sizes are multiplied by `scale`. Nothing is drawn outside `clip`.
typedef struct {
    float sheet_x, sheet_y;
    float screen_x, screen_y;
    float scale;
    float clip_x0, clip_y0, clip_x1, clip_y1;
    u32 ink;  // the theme's text colour, for "ink"
    C2D_TextBuf text_buffer;
} View;

// How many drawing pieces may still go on the screen this frame; citro2d has a fixed number per
// frame, so a huge drawing is drawn in part rather than not at all. Reset at the start of a frame.
void draw_budget_reset(int pieces);
void draw_items(const ItemList* items, const View* view);

#endif
