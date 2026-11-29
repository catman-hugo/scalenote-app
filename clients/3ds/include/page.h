// A page as the 3DS keeps it (0.7.7): the laptop prepares it in a simple form, already cut into
// lines that fit the top screen, so the 3DS only has to draw them. See docs/v0.8.0-3ds-plan.md and
// clients/3ds/README.md for the file format.
#ifndef SCALENOTE_PAGE_H
#define SCALENOTE_PAGE_H

#include <stdbool.h>
#include <stddef.h>

// Limits for what is read from the SD card: a page that goes past them is cut off there, so a
// broken or hostile file can never make the app run out of memory.
#define PAGE_MAX_LINES 4000
#define PAGE_MAX_LINE 240
#define PAGE_MAX_TITLE 120
#define PAGE_MAX_PAGES 200
#define PAGE_MAX_NAME 64

typedef enum {
    LINE_TEXT,    // a line of a paragraph
    LINE_HEADING, // a heading (one line)
    LINE_BULLET,  // the first line of a list item
    LINE_IMAGE,   // a slide or a picture: the text is its file name
    LINE_EMPTY,   // space between blocks
} LineKind;

typedef struct {
    LineKind kind;
    char text[PAGE_MAX_LINE + 1];
} PageLine;

typedef struct {
    char title[PAGE_MAX_TITLE + 1];
    PageLine* lines;
    size_t count;
} Page;

typedef struct {
    char folder[PAGE_MAX_NAME + 1]; // the page's folder under pages/
    char title[PAGE_MAX_TITLE + 1];
} PageEntry;

/** The folder the pages are kept in on the SD card. */
// The tests on a computer point this at the sample folder instead.
#ifndef PAGES_ROOT
#define PAGES_ROOT "sdmc:/3ds/ScaleNote/pages"
#endif

/** Lists the pages on the SD card, sorted by title. Returns how many (at most `max`). */
size_t page_list(PageEntry* entries, size_t max);

/** Reads one page. Returns false when it cannot be read; `page` is then empty. */
bool page_read(const char* folder, Page* page);

/** Frees what `page_read` took. */
void page_free(Page* page);

/** Reads one line of the file format into `line`. Returns false for a line that is not one. */
bool page_parse_line(const char* text, PageLine* line);

#endif
