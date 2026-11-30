// Laying out a page: which words go on which line at the chosen text size, and where pictures,
// drawings and animations go. The 3DS measures the words with its own font; the tests pass a
// simple measure instead, so this file needs no screen.
#ifndef SCALENOTE_LAYOUT_H
#define SCALENOTE_LAYOUT_H

#include <stdbool.h>
#include <stddef.h>

#include "markdown.h"

typedef enum { ROW_WORDS, ROW_RULE, ROW_MEDIA } RowKind;

typedef struct {
    RowKind kind;
    int block;        // which block of the page this row belongs to
    bool first;       // the first row of its block (where a list mark goes)
    float x, y, h;    // x from the left of the column, y from the top of the page
    float scale;      // text size
    char* text;       // the words on this row
} Row;

typedef struct {
    Row* rows;
    size_t count;
    float width;   // of the column
    float height;  // of the whole page
} Layout;

typedef struct {
    // The width of `text` at text size `scale`.
    float (*measure)(void* context, const char* text, float scale);
    // The width and height of a picture, drawing region or animation block, or false when it
    // cannot be shown (it then takes one row for a short message).
    bool (*media)(void* context, int block, float* width, float* height);
    void* context;
} Measures;

// Text size for each kind of row, from the chosen base size.
float layout_scale(BlockKind kind, int level, float base);
// The height of a row of text at `scale`.
float layout_row_height(float scale);
// How much room an animation block leaves under its picture for the step's title and text.
float layout_caption_height(float base);

bool layout_page(const Page* page, float width, float base, const Measures* measures, Layout* out);
void layout_free(Layout* layout);
// The first row that reaches below `y` (for keeping the place when the size changes).
size_t layout_row_at(const Layout* layout, float y);

#endif
