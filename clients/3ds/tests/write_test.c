// Tests for writing with the stylus (source/write.c): what a touch does with each tool, undo,
// moving the view, the limits, and that every stroke reaches the SD card.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "write.h"

int failures = 0;

static Writing w;
static const char* PAGE = "School/Cells.canvas.json";

static void stroke_from_to(float x0, float y0, float x1, float y1) {
    write_touch_down(&w, x0, y0);
    write_touch_move(&w, (x0 + x1) / 2, (y0 + y1) / 2);
    write_touch_move(&w, x1, y1);
    write_touch_up(&w);
}

static void touches_make_strokes_and_the_view_moves_the_sheet(void) {
    CHECK(write_open(&w, PAGE));
    stroke_from_to(10, 10, 50, 10);
    CHECK(w.ink.strokes.count == 1 && w.ink.strokes.items[0].count == 3 && w.ink.strokes.items[0].kind == ITEM_PEN);
    write_pan(&w, 100, 200);
    stroke_from_to(0, 0, 20, 0);
    const Item* second = &w.ink.strokes.items[1];
    CHECK(second->points[0].x == 100 && second->points[0].y == 200);
    // A point too close to the last adds nothing; a tap is a dot.
    write_touch_down(&w, 5, 5);
    write_touch_move(&w, 5.5f, 5.5f);
    write_touch_up(&w);
    CHECK(w.ink.strokes.count == 3 && w.ink.strokes.items[2].count == 1);
    // Tools, colour, width.
    write_next_tool(&w);
    CHECK(w.tool == TOOL_HIGHLIGHTER);
    write_step_colour(&w, -9);
    CHECK(w.colour == PEN_COLOUR_COUNT - 1);
    write_step_colour(&w, 1);
    CHECK(w.colour == 0);
    write_step_width(&w, 10);
    CHECK(w.width_index == 2);
    for (int i = 0; i < 10; i++) write_step_width(&w, 1);
    CHECK(w.width_index == WRITE_WIDTH_COUNT - 1);
    for (int i = 0; i < 10; i++) write_step_width(&w, -1);
    CHECK(w.width_index == 0);
    stroke_from_to(0, 0, 9, 9);
    CHECK(w.ink.strokes.items[3].kind == ITEM_HIGHLIGHTER && w.ink.strokes.items[3].colour == 0 && w.ink.strokes.items[3].width == 1);
    write_close(&w);
}

static void everything_drawn_is_kept_on_the_card(void) {
    Ink back;
    CHECK(ink_load(PAGE, &back) && back.strokes.count == 4);
    ink_free(&back);
    CHECK(write_open(&w, PAGE) && w.ink.strokes.count == 4);
}

static void undo_and_the_eraser_only_touch_strokes_from_this_3ds(void) {
    write_undo(&w);
    CHECK(w.ink.strokes.count == 3);
    // The eraser takes the stroke it passes over (the first one, along y = 10).
    w.tool = TOOL_ERASER;
    w.x = w.y = 0;
    write_touch_down(&w, 30, 40);
    write_touch_move(&w, 30, 25);
    CHECK(w.ink.strokes.count == 3);
    write_touch_move(&w, 30, 12);
    CHECK(w.ink.strokes.count == 2 && w.erasing);
    write_touch_up(&w);
    Ink back;
    CHECK(ink_load(PAGE, &back) && back.strokes.count == 2);
    ink_free(&back);
    // While the stylus is down, nothing else changes.
    write_touch_down(&w, 500, 500);
    write_next_tool(&w);
    write_undo(&w);
    write_pan(&w, 5, 5);
    CHECK(w.tool == TOOL_ERASER && w.ink.strokes.count == 2 && w.x == 0);
    write_touch_up(&w);
    while (w.ink.strokes.count) write_undo(&w);
    write_undo(&w);
    CHECK(ink_load(PAGE, &back) && back.strokes.count == 0);
    ink_free(&back);
    write_close(&w);
}

static void a_very_long_stroke_goes_on_as_another(void) {
    CHECK(write_open(&w, PAGE));
    write_touch_down(&w, 0, 0);
    for (int i = 1; i < INK_MAX_POINTS_PER_STROKE + 10; i++) write_touch_move(&w, (float)(i % 300), (float)(i / 300 + (i % 2) * 5));
    CHECK(w.stroking);
    write_touch_up(&w);
    CHECK(w.ink.strokes.count == 2 && w.ink.strokes.items[0].count == INK_MAX_POINTS_PER_STROKE);
    // The new stroke starts where the first ended.
    const Item* a = &w.ink.strokes.items[0];
    CHECK(w.ink.strokes.items[1].points[0].x == a->points[a->count - 1].x);
    while (w.ink.strokes.count) write_undo(&w);
    write_close(&w);
}

static void a_stroke_in_progress_can_be_drawn_and_the_view_is_limited(void) {
    CHECK(write_open(&w, PAGE));
    Item item;
    CHECK(!write_current(&w, &item));
    write_touch_down(&w, 3, 4);
    write_touch_move(&w, 30, 40);
    CHECK(write_current(&w, &item) && item.count == 2 && item.left == 3 && item.bottom == 40);
    write_touch_up(&w);
    write_undo(&w);
    write_pan(&w, 5e9f, -5e9f);
    CHECK(w.x == 900000.0f && w.y == -900000.0f);
    write_close(&w);
    CHECK(!write_open(&w, "../x.canvas.json") && !write_open(&w, "Page.md"));
    write_close(&w);
}

int main(void) {
    touches_make_strokes_and_the_view_moves_the_sheet();
    everything_drawn_is_kept_on_the_card();
    undo_and_the_eraser_only_touch_strokes_from_this_3ds();
    a_very_long_stroke_goes_on_as_another();
    a_stroke_in_progress_can_be_drawn_and_the_view_is_limited();
    printf("write: %s\n", failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
