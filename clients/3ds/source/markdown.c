// How a page's markdown becomes blocks. The page is read line by line: a line's first characters
// say what it is (a heading, a list item, a fence), and plain lines next to each other are one
// paragraph, as in markdown. Every limit below is there because the file may come from anywhere.
#include "markdown.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

#include "text.h"

#define MAX_TEXT (64 * 1024)  // one block's words; a longer paragraph is cut

typedef struct {
    const char* start;
    size_t length;
} Line;

// The next line of the text (without its "\n" or "\r\n"), or false at the end.
static bool next_line(const char** at, const char* end, Line* line) {
    if (*at >= end) return false;
    const char* p = *at;
    const char* stop = memchr(p, '\n', (size_t)(end - p));
    if (!stop) stop = end;
    line->start = p;
    line->length = (size_t)(stop - p);
    if (line->length && p[line->length - 1] == '\r') line->length--;
    *at = stop < end ? stop + 1 : end;
    return true;
}

static bool blank(Line line) {
    for (size_t i = 0; i < line.length; i++) {
        if (!isspace((unsigned char)line.start[i])) return false;
    }
    return true;
}

static bool starts(Line line, const char* word) {
    size_t n = strlen(word);
    return line.length >= n && memcmp(line.start, word, n) == 0;
}

static size_t spaces(Line line) {
    size_t i = 0;
    while (i < line.length && (line.start[i] == ' ' || line.start[i] == '\t')) i++;
    return i;
}

static Block* add(Page* page, BlockKind kind) {
    if (page->count >= MD_MAX_BLOCKS) return NULL;
    Block* block = &page->blocks[page->count++];
    memset(block, 0, sizeof *block);
    block->kind = kind;
    return block;
}

// ---- inline marks ----

// Appends `length` bytes to `out` if they fit.
static void put(char* out, size_t* n, const char* from, size_t length) {
    if (*n + length >= MAX_TEXT) return;
    memcpy(out + *n, from, length);
    *n += length;
}

// Where the `close` that ends a mark starting at `p` is, on the same text, or NULL.
static const char* find(const char* p, const char* end, const char* close) {
    size_t n = strlen(close);
    for (; p + n <= end; p++) {
        if (memcmp(p, close, n) == 0) return p;
    }
    return NULL;
}

// Whether a `mark` that ends a word (not followed by a letter or digit) comes after `p`.
static bool closes(const char* p, const char* end, char mark) {
    for (; p < end; p++) {
        if (*p == mark && p[-1] != ' ' && (p + 1 == end || !isalnum((unsigned char)p[1]))) return true;
    }
    return false;
}

char* md_inline(const char* line, size_t length) {
    char* out = malloc(MAX_TEXT);
    if (!out) return NULL;
    size_t n = 0;
    const char* p = line;
    const char* end = line + length;
    char open_mark = 0;
    while (p < end) {
        char c = *p;
        // An escaped character is shown as itself.
        if (c == '\\' && p + 1 < end && ispunct((unsigned char)p[1])) {
            put(out, &n, p + 1, 1);
            p += 2;
            continue;
        }
        // [[Page]] and [[Page|shown words]]: the shown words, or the page name.
        if (c == '[' && p + 1 < end && p[1] == '[') {
            const char* close = find(p + 2, end, "]]");
            if (close) {
                const char* bar = memchr(p + 2, '|', (size_t)(close - p - 2));
                const char* from = bar ? bar + 1 : p + 2;
                put(out, &n, from, (size_t)(close - from));
                p = close + 2;
                continue;
            }
        }
        // A footnote mark [^1] is shown as [1].
        if (c == '[' && p + 1 < end && p[1] == '^') {
            const char* close = memchr(p, ']', (size_t)(end - p));
            if (close && close - p < 48) {
                put(out, &n, "[", 1);
                put(out, &n, p + 2, (size_t)(close - p - 2));
                put(out, &n, "]", 1);
                p = close + 1;
                continue;
            }
        }
        // ![words](picture) inside a sentence and [words](address): the words.
        if ((c == '[' || (c == '!' && p + 1 < end && p[1] == '[')) ) {
            const char* open = c == '!' ? p + 1 : p;
            const char* close = find(open + 1, end, "](");
            const char* stop = close ? memchr(close + 2, ')', (size_t)(end - close - 2)) : NULL;
            if (close && stop && !memchr(open + 1, '\n', (size_t)(close - open - 1))) {
                put(out, &n, open + 1, (size_t)(close - open - 1));
                p = stop + 1;
                continue;
            }
        }
        // ** __ ~~ == and ` are marks only: dropped.
        if ((c == '*' || c == '~' || c == '=' || c == '_') && p + 1 < end && p[1] == c) {
            p += 2;
            continue;
        }
        if (c == '`') {
            p++;
            continue;
        }
        // A single * or _ opens emphasis when a word follows and a partner comes later; the partner
        // that ends a word closes it. A _ only opens at the start of a word, so snake_case stays.
        if ((c == '*' || c == '_') && open_mark == c && p > line && p[-1] != ' ') {
            open_mark = 0;
            p++;
            continue;
        }
        if ((c == '*' || c == '_') && !open_mark && p + 1 < end && p[1] != ' ' && (c == '*' || p == line || p[-1] == ' ') && closes(p + 1, end, c)) {
            open_mark = c;
            p++;
            continue;
        }
        // Tags such as <span class="sn-text-red"> or <br>: dropped, the words between kept.
        if (c == '<' && p + 1 < end && (isalpha((unsigned char)p[1]) || p[1] == '/')) {
            const char* close = memchr(p, '>', (size_t)(end - p));
            if (close && close - p < 200) {
                if (close - p >= 3 && (memcmp(p, "<br", 3) == 0)) put(out, &n, " ", 1);
                p = close + 1;
                continue;
            }
        }
        put(out, &n, p, 1);
        p++;
    }
    out[n] = '\0';
    text_cut_utf8(out, n);
    char* small = realloc(out, n + 1);
    return small ? small : out;
}

// ---- blocks ----

static bool text_block(Page* page, BlockKind kind, const char* words, size_t length) {
    Block* block = add(page, kind);
    if (!block) return true;
    block->text = md_inline(words, length);
    return block->text != NULL;
}

// A paragraph: its line breaks are spaces, as in markdown.
static bool paragraph_block(Page* page, const char* words, size_t length) {
    if (!text_block(page, BLOCK_TEXT, words, length)) return false;
    Block* last = &page->blocks[page->count - 1];
    if (!last->text) return true;
    char* to = last->text;
    for (const char* from = last->text; *from; from++) {
        if (*from == '\r') continue;
        *to++ = *from == '\n' ? ' ' : *from;
    }
    *to = '\0';
    return true;
}

// A picture line: ![words](path) or ![[name]] (with an optional |width), and nothing else.
static bool picture_line(Line line, char* path, size_t size) {
    const char* p = line.start;
    const char* end = line.start + line.length;
    while (end > p && isspace((unsigned char)end[-1])) end--;
    if (end - p >= 5 && memcmp(p, "![[", 3) == 0 && memcmp(end - 2, "]]", 2) == 0) {
        const char* name = p + 3;
        const char* stop = end - 2;
        const char* bar = memchr(name, '|', (size_t)(stop - name));
        text_copy_n(path, size, name, (size_t)((bar ? bar : stop) - name));
        return true;
    }
    if (end - p >= 5 && memcmp(p, "![", 2) == 0 && end[-1] == ')') {
        const char* middle = find(p + 2, end, "](");
        if (!middle) return false;
        const char* from = middle + 2;
        const char* stop = end - 1;
        // A title after the path ("a.png "Title"") is not part of it.
        const char* space = memchr(from, ' ', (size_t)(stop - from));
        if (space) stop = space;
        if (*from == '<' && stop > from && stop[-1] == '>') { from++; stop--; }
        // %20 and the like stand for characters.
        size_t n = 0;
        for (const char* q = from; q < stop && n + 1 < size; q++) {
            if (*q == '%' && stop - q > 2 && isxdigit((unsigned char)q[1]) && isxdigit((unsigned char)q[2])) {
                char hex[3] = {q[1], q[2], 0};
                path[n++] = (char)strtol(hex, NULL, 16);
                q += 2;
            } else {
                path[n++] = *q;
            }
        }
        path[n] = '\0';
        return n > 0;
    }
    return false;
}

// The lines of a fence ```kind ... ``` from `at` on. Returns the text inside (not including the
// fences) and moves `at` past the closing fence, or to the end when there is none.
static Line fence_body(const char** at, const char* end, const char* fence) {
    Line body = {*at, 0};
    Line line;
    const char* before = *at;
    while (next_line(at, end, &line)) {
        if (starts(line, fence)) {
            body.length = (size_t)(line.start - body.start);
            if (body.length && body.start[body.length - 1] == '\n') body.length--;
            return body;
        }
        before = *at;
    }
    body.length = (size_t)(before - body.start);
    return body;
}

// "key: value" lines of a ScaleNote fence.
static bool fence_value(Line body, const char* key, char* out, size_t size) {
    const char* at = body.start;
    const char* end = body.start + body.length;
    Line line;
    size_t n = strlen(key);
    while (next_line(&at, end, &line)) {
        if (line.length > n + 1 && memcmp(line.start, key, n) == 0 && line.start[n] == ':') {
            const char* v = line.start + n + 1;
            while (v < line.start + line.length && *v == ' ') v++;
            text_copy_n(out, size, v, (size_t)(line.start + line.length - v));
            return true;
        }
    }
    return false;
}

static bool valid_id(const char* id) {
    size_t n = strlen(id);
    if (n < 6 || n > 16) return false;
    for (size_t i = 0; i < n; i++) {
        if (!(islower((unsigned char)id[i]) || isdigit((unsigned char)id[i]))) return false;
    }
    return true;
}

static bool fence(Page* page, Line open, const char** at, const char* end) {
    char marker[4] = {0};
    memcpy(marker, open.start, 3);
    const char* info = open.start + 3;
    size_t info_length = open.length - 3;
    Line body = fence_body(at, end, marker);
    char id[MD_ID] = "";
    if (info_length == 17 && memcmp(info, "scalenote-canvas", 16) == 0) info_length = 16;
    if (info_length == 16 && memcmp(info, "scalenote-canvas", 16) == 0 && fence_value(body, "id", id, sizeof id) && valid_id(id)) {
        Block* block = add(page, BLOCK_CANVAS);
        if (block) text_copy(block->id, sizeof block->id, id);
        return true;
    }
    if (info_length >= 19 && memcmp(info, "scalenote-animation", 19) == 0 && fence_value(body, "id", id, sizeof id) && valid_id(id)) {
        Block* block = add(page, BLOCK_ANIMATION);
        if (!block) return true;
        text_copy(block->id, sizeof block->id, id);
        char value[32] = "";
        block->show = SHOW_STEPS;
        if (fence_value(body, "show", value, sizeof value)) {
            if (strcmp(value, "video") == 0) block->show = SHOW_VIDEO;
            else if (strcmp(value, "loop") == 0) block->show = SHOW_LOOP;
        }
        block->fps = 2.0f;
        if (fence_value(body, "fps", value, sizeof value)) {
            float fps = strtof(value, NULL);
            if (fps >= 0.5f && fps <= 30.0f) block->fps = fps;
        }
        return true;
    }
    // Any other fence: its lines as they are.
    Block* block = add(page, BLOCK_CODE);
    if (!block) return true;
    size_t length = body.length < MAX_TEXT - 1 ? body.length : MAX_TEXT - 1;
    block->text = malloc(length + 1);
    if (!block->text) return false;
    text_copy_n(block->text, length + 1, body.start, length);
    return true;
}

// A list item: "- ", "* ", "+ " or "1. ", with an optional "[ ] " or "[x] " after it. Says where
// the mark and the words are, or false when the line is not a list item.
typedef struct {
    size_t indent, mark_start, mark_end, words;
} ListParts;

static bool list_parts(Line line, ListParts* parts) {
    size_t indent = 0, i = 0;
    while (i < line.length && (line.start[i] == ' ' || line.start[i] == '\t')) {
        indent += line.start[i] == '\t' ? 4 : 1;
        i++;
    }
    size_t mark_start = i;
    if (i < line.length && (line.start[i] == '-' || line.start[i] == '*' || line.start[i] == '+')) {
        i++;
    } else {
        while (i < line.length && isdigit((unsigned char)line.start[i]) && i - mark_start < 9) i++;
        if (i == mark_start || i >= line.length || (line.start[i] != '.' && line.start[i] != ')')) return false;
        i++;
    }
    if (i >= line.length || line.start[i] != ' ') return false;
    parts->indent = indent;
    parts->mark_start = mark_start;
    parts->mark_end = i;
    while (i < line.length && line.start[i] == ' ') i++;
    parts->words = i;
    return true;
}

static bool list_item(Page* page, Line line, ListParts parts) {
    Block* block = add(page, BLOCK_BULLET);
    if (!block) return true;
    size_t i = parts.words;
    block->level = (int)(parts.indent / 2 > 6 ? 6 : parts.indent / 2);
    char mark = line.start[parts.mark_start];
    if (mark == '-' || mark == '*' || mark == '+') {
        text_copy(block->marker, sizeof block->marker, "\xE2\x80\xA2");  // a round dot
    } else {
        text_copy_n(block->marker, sizeof block->marker, line.start + parts.mark_start, parts.mark_end - parts.mark_start);
    }
    if (line.length - i >= 3 && line.start[i] == '[' && line.start[i + 2] == ']' && (line.start[i + 1] == ' ' || line.start[i + 1] == 'x' || line.start[i + 1] == 'X')) {
        text_copy(block->marker, sizeof block->marker, line.start[i + 1] == ' ' ? "[ ]" : "[x]");
        i += 3;
        while (i < line.length && line.start[i] == ' ') i++;
    }
    block->text = md_inline(line.start + i, line.length - i);
    return block->text != NULL;
}

// A table row "| a | b |" becomes "a  |  b". The line under the header (|---|) is left out.
static bool table_row(Page* page, Line line) {
    bool divider = true;
    for (size_t i = 0; i < line.length; i++) {
        if (!strchr("|-: \t", line.start[i])) divider = false;
    }
    if (divider) return true;
    char* row = malloc(line.length * 6 + 8);  // each "|" can become "  |  "
    if (!row) return false;
    size_t n = 0;
    const char* p = line.start + 1;
    const char* end = line.start + line.length;
    while (end > p && (end[-1] == ' ' || end[-1] == '|')) end--;
    while (p < end) {
        // One cell, from here to the next | that is not escaped, without spaces around it.
        const char* stop = p;
        while (stop < end && !(*stop == '|' && stop[-1] != '\\')) stop++;
        const char* a = p;
        const char* b = stop;
        while (a < b && *a == ' ') a++;
        while (b > a && b[-1] == ' ') b--;
        if (n) { memcpy(row + n, "  |  ", 5); n += 5; }
        memcpy(row + n, a, (size_t)(b - a));
        n += (size_t)(b - a);
        p = stop < end ? stop + 1 : end;
    }
    bool ok = text_block(page, BLOCK_TEXT, row, n);
    free(row);
    return ok;
}

bool md_parse(const char* text, size_t length, Page* page) {
    memset(page, 0, sizeof *page);
    page->blocks = calloc(MD_MAX_BLOCKS, sizeof *page->blocks);
    if (!page->blocks) return false;
    const char* at = text;
    const char* end = text + length;
    Line line;
    // Page settings at the top ("---" ... "---") are not part of the text.
    const char* first = at;
    if (next_line(&first, end, &line) && line.length == 3 && starts(line, "---")) {
        const char* look = first;
        while (next_line(&look, end, &line)) {
            if (line.length == 3 && starts(line, "---")) {
                at = look;
                break;
            }
        }
    }
    const char* paragraph = NULL;
    size_t paragraph_length = 0;
    bool ok = true;
    while (ok && next_line(&at, end, &line)) {
        size_t lead = spaces(line);
        Line rest = {line.start + lead, line.length - lead};
        char path[MD_MAX_PATH];
        ListParts parts;
        bool is_list = list_parts(line, &parts);
        bool is_rule = rest.length >= 3 && (starts(rest, "---") || starts(rest, "***") || starts(rest, "___")) && blank((Line){rest.start + 3, rest.length - 3});
        bool plain = !blank(line) && !is_list && !is_rule && !(rest.length && (rest.start[0] == '#' || rest.start[0] == '>' || rest.start[0] == '|')) &&
                     !starts(rest, "```") && !starts(rest, "~~~") && !starts(rest, "$$") && !picture_line(rest, path, sizeof path);
        // Words that go on from the line before are one paragraph, as in markdown.
        if (plain && paragraph) {
            paragraph_length = (size_t)(line.start + line.length - paragraph);
            continue;
        }
        if (paragraph) {
            ok = paragraph_block(page, paragraph, paragraph_length);
            paragraph = NULL;
        }
        if (!ok) break;
        if (blank(line)) {
            if (page->count && page->blocks[page->count - 1].kind != BLOCK_EMPTY) add(page, BLOCK_EMPTY);
        } else if (starts(rest, "```") || starts(rest, "~~~")) {
            ok = fence(page, rest, &at, end);
        } else if (starts(rest, "$$")) {
            // A formula on its own lines is shown as it is written.
            Line one = {rest.start + 2, rest.length - 2};
            Line body = one;
            if (!(one.length >= 2 && memcmp(one.start + one.length - 2, "$$", 2) == 0)) body = fence_body(&at, end, "$$");
            Block* block = add(page, BLOCK_CODE);
            if (block) {
                block->text = malloc(body.length + 1);
                ok = block->text != NULL;
                if (ok) text_copy_n(block->text, body.length + 1, body.start, body.length);
            }
        } else if (rest.start[0] == '#') {
            size_t level = 0;
            while (level < rest.length && rest.start[level] == '#') level++;
            if (level <= 6 && level < rest.length && rest.start[level] == ' ') {
                ok = text_block(page, BLOCK_HEADING, rest.start + level + 1, rest.length - level - 1);
                if (ok && page->count) page->blocks[page->count - 1].level = (int)level;
            } else {
                paragraph = line.start;  // a #tag at the start of a sentence
                paragraph_length = line.length;
            }
        } else if (is_rule) {
            add(page, BLOCK_RULE);
        } else if (rest.start[0] == '>') {
            size_t skip = rest.length > 1 && rest.start[1] == ' ' ? 2 : 1;
            Line inside = {rest.start + skip, rest.length - skip};
            // A callout "> [!note] Title" shows its title.
            if (starts(inside, "[!")) {
                const char* close = memchr(inside.start, ']', inside.length);
                if (close) {
                    size_t gone = (size_t)(close + 1 - inside.start);
                    inside.start += gone;
                    inside.length -= gone;
                    if (inside.length && (inside.start[0] == '-' || inside.start[0] == '+')) { inside.start++; inside.length--; }
                    while (inside.length && inside.start[0] == ' ') { inside.start++; inside.length--; }
                }
            }
            ok = text_block(page, BLOCK_QUOTE, inside.start, inside.length);
        } else if (rest.start[0] == '|') {
            ok = table_row(page, rest);
        } else if (picture_line(rest, path, sizeof path)) {
            Block* block = add(page, BLOCK_IMAGE);
            if (block) text_copy(block->path, sizeof block->path, path);
        } else if (is_list) {
            ok = list_item(page, line, parts);
        } else {
            paragraph = line.start;
            paragraph_length = line.length;
        }
    }
    if (ok && paragraph) {
        ok = paragraph_block(page, paragraph, paragraph_length);
    }
    if (!ok) {
        md_free(page);
        return false;
    }
    return true;
}

void md_free(Page* page) {
    if (page->blocks) {
        for (size_t i = 0; i < page->count; i++) free(page->blocks[i].text);
    }
    free(page->blocks);
    memset(page, 0, sizeof *page);
}
