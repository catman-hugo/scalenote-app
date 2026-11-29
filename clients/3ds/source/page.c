// Reading the pages the laptop prepared for the 3DS (0.7.7). The file format is in
// clients/3ds/README.md. Everything read is checked against the limits in page.h: a line that is
// too long is cut, a file with too many lines stops there, and an unknown line is skipped.

#include "page.h"

#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define FILE_MAGIC "SCALENOTE-3DS 1"

// Copies at most `size - 1` bytes and always ends the copy, unlike strncpy.
static void copy_text(char* to, size_t size, const char* from) {
    size_t length = strlen(from);
    if (length >= size) length = size - 1;
    memcpy(to, from, length);
    to[length] = '\0';
}

// Takes the line end ("\n" or "\r\n") off a line read with fgets.
static void trim_end(char* text) {
    size_t length = strlen(text);
    while (length > 0 && (text[length - 1] == '\n' || text[length - 1] == '\r')) text[--length] = '\0';
}

bool page_parse_line(const char* text, PageLine* line) {
    if (strlen(text) < 2 || text[1] != '|') return false;
    switch (text[0]) {
        case 'T': line->kind = LINE_TEXT; break;
        case 'H': line->kind = LINE_HEADING; break;
        case 'B': line->kind = LINE_BULLET; break;
        case 'I': line->kind = LINE_IMAGE; break;
        case 'E': line->kind = LINE_EMPTY; break;
        default: return false;
    }
    copy_text(line->text, sizeof line->text, text + 2);
    // A picture's name is only a file name inside the page's folder: no folders, no way out.
    if (line->kind == LINE_IMAGE && (strchr(line->text, '/') || strchr(line->text, '\\') || strstr(line->text, ".."))) return false;
    return true;
}

// Opens a page's file and checks its first lines; reads the title into `title`.
static FILE* open_page(const char* folder, char* title, size_t title_size) {
    char path[256];
    snprintf(path, sizeof path, "%s/%s/page.txt", PAGES_ROOT, folder);
    FILE* file = fopen(path, "r");
    if (!file) return NULL;
    char text[PAGE_MAX_LINE + 8];
    if (!fgets(text, sizeof text, file)) goto bad;
    trim_end(text);
    if (strcmp(text, FILE_MAGIC) != 0) goto bad;
    if (!fgets(text, sizeof text, file)) goto bad;
    trim_end(text);
    if (strncmp(text, "title: ", 7) != 0) goto bad;
    copy_text(title, title_size, text + 7);
    if (!fgets(text, sizeof text, file)) goto bad;
    trim_end(text);
    if (strcmp(text, "---") != 0) goto bad;
    return file;
bad:
    fclose(file);
    return NULL;
}

// Compares titles without caring about capital letters (plain ASCII is enough to sort a list).
static int by_title(const void* a, const void* b) {
    const unsigned char* x = (const unsigned char*)((const PageEntry*)a)->title;
    const unsigned char* y = (const unsigned char*)((const PageEntry*)b)->title;
    for (;; x++, y++) {
        int cx = (*x >= 'A' && *x <= 'Z') ? *x + 32 : *x;
        int cy = (*y >= 'A' && *y <= 'Z') ? *y + 32 : *y;
        if (cx != cy || cx == 0) return cx - cy;
    }
}

size_t page_list(PageEntry* entries, size_t max) {
    DIR* dir = opendir(PAGES_ROOT);
    if (!dir) return 0;
    size_t count = 0;
    struct dirent* item;
    while (count < max && (item = readdir(dir)) != NULL) {
        if (item->d_name[0] == '.' || strlen(item->d_name) > PAGE_MAX_NAME) continue;
        PageEntry* entry = &entries[count];
        FILE* file = open_page(item->d_name, entry->title, sizeof entry->title);
        if (!file) continue;
        fclose(file);
        copy_text(entry->folder, sizeof entry->folder, item->d_name);
        count++;
    }
    closedir(dir);
    qsort(entries, count, sizeof *entries, by_title);
    return count;
}

bool page_read(const char* folder, Page* page) {
    memset(page, 0, sizeof *page);
    FILE* file = open_page(folder, page->title, sizeof page->title);
    if (!file) return false;
    size_t capacity = 64;
    page->lines = malloc(capacity * sizeof *page->lines);
    if (!page->lines) {
        fclose(file);
        return false;
    }
    char text[PAGE_MAX_LINE + 8];
    while (page->count < PAGE_MAX_LINES && fgets(text, sizeof text, file)) {
        // A line longer than the buffer comes in pieces; the rest of it is skipped.
        bool whole = strchr(text, '\n') != NULL || feof(file);
        trim_end(text);
        if (!whole) {
            int c;
            while ((c = fgetc(file)) != EOF && c != '\n') {}
        }
        if (page->count == capacity) {
            capacity *= 2;
            PageLine* bigger = realloc(page->lines, capacity * sizeof *page->lines);
            if (!bigger) break;
            page->lines = bigger;
        }
        if (page_parse_line(text, &page->lines[page->count])) page->count++;
    }
    fclose(file);
    return true;
}

void page_free(Page* page) {
    free(page->lines);
    page->lines = NULL;
    page->count = 0;
}
