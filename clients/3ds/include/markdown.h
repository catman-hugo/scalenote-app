// Reading a page's markdown into blocks the 3DS can draw. Only what reading needs: headings, text,
// lists, quotes, code, pictures, tables as text, and the drawing and animation blocks. Inline marks
// (bold, links, colours) are taken off, and anything not understood is shown as plain text, so no
// words are ever hidden. The page file itself is never changed.
#ifndef SCALENOTE_MARKDOWN_H
#define SCALENOTE_MARKDOWN_H

#include <stdbool.h>
#include <stddef.h>

#define MD_MAX_BLOCKS 8000
#define MD_MAX_PATH 512
#define MD_ID 17

typedef enum {
    BLOCK_HEADING,
    BLOCK_TEXT,
    BLOCK_BULLET,
    BLOCK_QUOTE,
    BLOCK_CODE,
    BLOCK_RULE,
    BLOCK_IMAGE,
    BLOCK_CANVAS,
    BLOCK_ANIMATION,
    BLOCK_EMPTY,
} BlockKind;

typedef enum { SHOW_STEPS, SHOW_VIDEO, SHOW_LOOP } AnimationShow;

typedef struct {
    BlockKind kind;
    int level;              // heading 1 to 6, or how deep a list item is (0 is not indented)
    char marker[8];         // a list item's mark: "•", "1.", "[ ]" or "[x]"
    char* text;             // the words, marks taken off; may hold '\n' (code)
    char path[MD_MAX_PATH]; // a picture: its path as written, without escapes
    char id[MD_ID];         // a drawing block's region or an animation
    AnimationShow show;
    float fps;
} Block;

typedef struct {
    Block* blocks;
    size_t count;
} Page;

// Reads `text` (`length` bytes). False only when there is no memory; a page that is not
// understood still gives blocks of plain text.
bool md_parse(const char* text, size_t length, Page* page);
void md_free(Page* page);

// The words of a line with the inline marks taken off (a new string, free it). For the tests.
char* md_inline(const char* line, size_t length);

#endif
