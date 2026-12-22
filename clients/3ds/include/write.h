// Writing on a page's drawing with the stylus (0.9.1): the pen, the highlighter and an eraser, a
// colour and a width, undo, and moving the view over the sheet. Only the strokes drawn here can be
// erased or undone: a stroke that is already in the page's drawing belongs to the computer (see
// ink.h). This file holds what happens; main.c only draws it and passes the buttons and the touch.
#ifndef SCALENOTE_WRITE_H
#define SCALENOTE_WRITE_H

#include <stdbool.h>

#include "ink.h"

typedef enum { TOOL_PEN, TOOL_HIGHLIGHTER, TOOL_ERASER, TOOL_COUNT } WriteTool;

#define WRITE_WIDTH_COUNT 6
#define WRITE_ERASER_RADIUS 8.0f
// The stylus is sampled every frame; a point closer than this to the last one adds nothing.
#define WRITE_MIN_STEP 1.5f

typedef struct {
    Ink ink;                // the strokes waiting for the computer
    char path[INK_PATH_MAX];  // the drawing they are for
    WriteTool tool;
    int colour;             // an index into PEN_NAMES
    int width_index;
    float x, y;             // the sheet point at the top left of the bottom screen
    Point stroke[INK_MAX_POINTS_PER_STROKE];
    int stroke_count;
    bool stroking;          // the stylus is down with a pen or highlighter
    bool erasing;           // the stylus is down with the eraser
    bool erased;            // something was erased since the stylus went down
    bool failed;            // the last save did not work (full or locked card)
} Writing;

extern const float WRITE_WIDTHS[WRITE_WIDTH_COUNT];

// Starts writing on the drawing at `canvas_path`, with what already waits for it. False when the
// path is not a drawing's.
bool write_open(Writing* w, const char* canvas_path);
void write_close(Writing* w);

void write_touch_down(Writing* w, float px, float py);
void write_touch_move(Writing* w, float px, float py);
void write_touch_up(Writing* w);

// The tool, colour and width, one step forward (or back with a negative number).
void write_next_tool(Writing* w);
void write_step_colour(Writing* w, int step);
void write_step_width(Writing* w, int step);
// Takes back the last stroke drawn on this 3DS. Ignored while the stylus is down.
void write_undo(Writing* w);
// Moves the view over the sheet. Ignored while the stylus is down.
void write_pan(Writing* w, float dx, float dy);

float write_width(const Writing* w);
// A stroke being drawn, as an item that can be drawn like the others (its points are w->stroke).
bool write_current(const Writing* w, Item* item);

#endif
