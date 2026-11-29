// Tests for the page reader (source/page.c), run on a computer, not a 3DS: page.c only uses the
// C library, so it builds here unchanged. `make test` builds it with PAGES_ROOT pointing at a
// folder the test fills, then runs it.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "page.h"

static int failures = 0;

#define CHECK(condition) do { \
    if (!(condition)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #condition); failures++; } \
} while (0)

static void write_file(const char* folder, const char* text) {
    char path[300];
    snprintf(path, sizeof path, "%s/%s", PAGES_ROOT, folder);
    mkdir(path, 0700);
    snprintf(path, sizeof path, "%s/%s/page.txt", PAGES_ROOT, folder);
    FILE* file = fopen(path, "w");
    if (!file) { printf("FAIL could not write %s\n", path); failures++; return; }
    fputs(text, file);
    fclose(file);
}

static void test_lines(void) {
    PageLine line;
    CHECK(page_parse_line("T|Hello", &line) && line.kind == LINE_TEXT && strcmp(line.text, "Hello") == 0);
    CHECK(page_parse_line("H|Title", &line) && line.kind == LINE_HEADING);
    CHECK(page_parse_line("B|Item", &line) && line.kind == LINE_BULLET);
    CHECK(page_parse_line("E|", &line) && line.kind == LINE_EMPTY);
    CHECK(page_parse_line("I|slide-1.bmp", &line) && line.kind == LINE_IMAGE);
    // A picture name may not leave the page's folder.
    CHECK(!page_parse_line("I|../other/slide.bmp", &line));
    CHECK(!page_parse_line("I|sub/slide.bmp", &line));
    CHECK(!page_parse_line("I|..\\slide.bmp", &line));
    CHECK(!page_parse_line("X|unknown", &line));
    CHECK(!page_parse_line("T", &line));
    CHECK(!page_parse_line("", &line));
    // A line longer than the limit is cut, not overflowed.
    char long_line[1000];
    memset(long_line, 'a', sizeof long_line - 1);
    long_line[0] = 'T';
    long_line[1] = '|';
    long_line[sizeof long_line - 1] = '\0';
    CHECK(page_parse_line(long_line, &line) && strlen(line.text) == PAGE_MAX_LINE);
}

static void test_files(void) {
    write_file("b-good", "SCALENOTE-3DS 1\ntitle: Biology\n---\nH|Cells\r\nT|A line\nX|skipped\nE|\n");
    write_file("a-good", "SCALENOTE-3DS 1\ntitle: algebra\n---\nT|x\n");
    write_file("bad-magic", "SCALENOTE-3DS 2\ntitle: Later format\n---\nT|x\n");
    write_file("bad-title", "SCALENOTE-3DS 1\nname: No title\n---\n");
    write_file("empty", "");

    Page page;
    CHECK(page_read("b-good", &page));
    CHECK(strcmp(page.title, "Biology") == 0);
    CHECK(page.count == 3);
    if (page.count == 3) {
        CHECK(page.lines[0].kind == LINE_HEADING && strcmp(page.lines[0].text, "Cells") == 0);
        CHECK(page.lines[1].kind == LINE_TEXT);
        CHECK(page.lines[2].kind == LINE_EMPTY);
    }
    page_free(&page);
    CHECK(page.lines == NULL);

    CHECK(!page_read("bad-magic", &page));
    CHECK(!page_read("bad-title", &page));
    CHECK(!page_read("empty", &page));
    CHECK(!page_read("missing", &page));

    // Only good pages are listed, sorted by title whatever the case of the letters.
    PageEntry entries[PAGE_MAX_PAGES];
    size_t count = page_list(entries, PAGE_MAX_PAGES);
    CHECK(count == 2);
    if (count == 2) {
        CHECK(strcmp(entries[0].title, "algebra") == 0 && strcmp(entries[0].folder, "a-good") == 0);
        CHECK(strcmp(entries[1].title, "Biology") == 0);
    }
    CHECK(page_list(entries, 1) == 1);
}

int main(void) {
    test_lines();
    test_files();
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("page tests passed\n");
    return 0;
}
