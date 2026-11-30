#include "layout.h"

#include <stdlib.h>
#include <string.h>

#include "text.h"

#define MAX_ROWS 60000
#define MAX_MEDIA_HEIGHT 2000.0f  // a very tall picture is shown smaller

typedef struct {
    Layout* layout;
    size_t capacity;
    const Measures* m;
    float y;
} Builder;

float layout_scale(BlockKind kind, int level, float base) {
    if (kind == BLOCK_HEADING) {
        static const float sizes[] = {1.0f, 1.5f, 1.3f, 1.15f, 1.05f, 1.0f, 1.0f};
        return base * sizes[level >= 1 && level <= 6 ? level : 6];
    }
    if (kind == BLOCK_CODE) return base * 0.9f;
    return base;
}

float layout_row_height(float scale) {
    return 32.0f * scale;
}

float layout_caption_height(float base) {
    return 2.0f * layout_row_height(base) + 4.0f;
}

static Row* add_row(Builder* b) {
    Layout* l = b->layout;
    if (l->count >= MAX_ROWS) return NULL;
    if (l->count == b->capacity) {
        size_t bigger = b->capacity ? b->capacity * 2 : 256;
        Row* rows = realloc(l->rows, bigger * sizeof *rows);
        if (!rows) return NULL;
        l->rows = rows;
        b->capacity = bigger;
    }
    Row* row = &l->rows[l->count++];
    memset(row, 0, sizeof *row);
    return row;
}

static bool words_row(Builder* b, int block, bool first, float x, float scale, const char* from, size_t length) {
    Row* row = add_row(b);
    if (!row) return true;  // past the limit: the rest of the page is left out, nothing breaks
    row->kind = ROW_WORDS;
    row->block = block;
    row->first = first;
    row->x = x;
    row->y = b->y;
    row->h = layout_row_height(scale);
    row->scale = scale;
    row->text = malloc(length + 1);
    if (!row->text) return false;
    text_copy_n(row->text, length + 1, from, length);
    b->y += row->h;
    return true;
}

static size_t char_length(const char* p) {
    unsigned char c = (unsigned char)*p;
    size_t n = c < 0x80 ? 1 : c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1;
    for (size_t i = 1; i < n; i++) {
        if (!p[i]) return i;
    }
    return n;
}

static float width_of(const Builder* b, const char* from, size_t length, float scale) {
    char piece[512];
    if (length >= sizeof piece) length = sizeof piece - 1;
    text_copy_n(piece, sizeof piece, from, length);
    return b->m->measure(b->m->context, piece, scale);
}

// Breaks one line of text (no '\n' in it) into rows that fit `room`, word by word. A word wider
// than the room is broken between characters.
static bool wrap(Builder* b, int block, bool* first, float x, float room, float scale, const char* from, size_t length) {
    const char* p = from;
    const char* end = from + length;
    if (p == end) return words_row(b, block, *first, x, scale, p, 0) && ((*first = false), true);
    while (p < end) {
        const char* row_start = p;
        const char* row_end = p;   // after the last word that fits
        const char* q = p;
        while (q < end) {
            const char* word_end = q;
            while (word_end < end && *word_end != ' ') word_end++;
            // Up to the end of this word, with the spaces before it.
            if (width_of(b, row_start, (size_t)(word_end - row_start), scale) <= room) {
                row_end = word_end;
                q = word_end;
                while (q < end && *q == ' ') q++;
                continue;
            }
            break;
        }
        if (row_end == row_start) {
            // Not even one word fits: as many characters as fit, at least one.
            const char* c = row_start;
            row_end = row_start + char_length(row_start);
            while (row_end < end) {
                c = row_end + char_length(row_end);
                if (c > end || width_of(b, row_start, (size_t)(c - row_start), scale) > room) break;
                row_end = c;
            }
            q = row_end;
        }
        if (!words_row(b, block, *first, x, scale, row_start, (size_t)(row_end - row_start))) return false;
        *first = false;
        p = q;
        while (p < end && *p == ' ') p++;
    }
    return true;
}

static bool text_rows(Builder* b, int block, float x, float room, float scale, const char* text) {
    bool first = true;
    const char* p = text;
    while (true) {
        const char* stop = strchr(p, '\n');
        size_t length = stop ? (size_t)(stop - p) : strlen(p);
        if (!wrap(b, block, &first, x, room, scale, p, length)) return false;
        if (!stop) return true;
        p = stop + 1;
    }
}

static bool media_row(Builder* b, int block, float room, float base, bool caption) {
    float w = 0, h = 0;
    Row* row = add_row(b);
    if (!row) return true;
    row->kind = ROW_MEDIA;
    row->block = block;
    row->first = true;
    row->y = b->y;
    row->scale = base;
    if (b->m->media && b->m->media(b->m->context, block, &w, &h) && w > 0 && h > 0) {
        float height = room * h / w;
        if (height > MAX_MEDIA_HEIGHT) height = MAX_MEDIA_HEIGHT;
        row->h = height + (caption ? layout_caption_height(base) : 0);
    } else {
        row->h = layout_row_height(base);  // room for a short message
    }
    b->y += row->h + 6.0f;
    return true;
}

bool layout_page(const Page* page, float width, float base, const Measures* measures, Layout* out) {
    memset(out, 0, sizeof *out);
    out->width = width;
    Builder b = {out, 0, measures, 4.0f};
    float gap = layout_row_height(base) * 0.3f;
    for (size_t i = 0; i < page->count; i++) {
        const Block* block = &page->blocks[i];
        int index = (int)i;
        bool ok = true;
        float scale = layout_scale(block->kind, block->level, base);
        switch (block->kind) {
            case BLOCK_HEADING:
                b.y += gap;
                ok = text_rows(&b, index, 0, width, scale, block->text ? block->text : "");
                break;
            case BLOCK_TEXT:
                ok = text_rows(&b, index, 0, width, scale, block->text ? block->text : "");
                b.y += gap * 0.5f;
                break;
            case BLOCK_BULLET: {
                // The words start after the mark; deeper items start further in.
                float indent = (float)block->level * 24.0f * base / 0.5f;
                float mark = measures->measure(measures->context, block->marker, scale) + 8.0f * base / 0.5f;
                if (indent + mark > width / 2) indent = width / 2 - mark;
                ok = text_rows(&b, index, indent + mark, width - indent - mark, scale, block->text ? block->text : "");
                break;
            }
            case BLOCK_QUOTE:
                ok = text_rows(&b, index, 12.0f, width - 12.0f, scale, block->text ? block->text : "");
                break;
            case BLOCK_CODE:
                b.y += gap * 0.5f;
                ok = text_rows(&b, index, 6.0f, width - 12.0f, scale, block->text ? block->text : "");
                b.y += gap * 0.5f;
                break;
            case BLOCK_RULE: {
                Row* row = add_row(&b);
                if (row) {
                    row->kind = ROW_RULE;
                    row->block = index;
                    row->y = b.y;
                    row->h = gap * 2;
                    b.y += row->h;
                }
                break;
            }
            case BLOCK_IMAGE:
            case BLOCK_CANVAS:
                ok = media_row(&b, index, width, base, false);
                break;
            case BLOCK_ANIMATION:
                ok = media_row(&b, index, width, base, true);
                break;
            case BLOCK_EMPTY:
                b.y += gap;
                break;
        }
        if (!ok) {
            layout_free(out);
            return false;
        }
    }
    out->height = b.y + 8.0f;
    return true;
}

void layout_free(Layout* layout) {
    for (size_t i = 0; i < layout->count; i++) free(layout->rows[i].text);
    free(layout->rows);
    memset(layout, 0, sizeof *layout);
}

size_t layout_row_at(const Layout* layout, float y) {
    for (size_t i = 0; i < layout->count; i++) {
        if (layout->rows[i].y + layout->rows[i].h > y) return i;
    }
    return layout->count ? layout->count - 1 : 0;
}
