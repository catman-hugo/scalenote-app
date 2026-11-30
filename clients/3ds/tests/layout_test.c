// Tests for laying out a page (source/layout.c) with a pretend font: every byte is 10 wide at size 1.
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "layout.h"
#include "markdown.h"

int failures = 0;

static float measure(void* context, const char* text, float scale) {
    (void)context;
    return (float)strlen(text) * 10.0f * scale;
}

static bool media(void* context, int block, float* w, float* h) {
    (void)context;
    if (block == 99) return false;
    *w = 400;
    *h = 300;
    return true;
}

static Layout lay(const char* text, float width, Page* page) {
    CHECK(md_parse(text, strlen(text), page));
    Measures m = {measure, media, NULL};
    Layout layout;
    CHECK(layout_page(page, width, 1.0f, &m, &layout));
    return layout;
}

static void test_wrap(void) {
    Page page;
    // 100 wide holds 10 characters: "aaaa bbbb" fits, " cccc" does not.
    Layout l = lay("aaaa bbbb cccc dddd", 100, &page);
    CHECK(l.count == 2);
    if (l.count == 2) {
        CHECK(strcmp(l.rows[0].text, "aaaa bbbb") == 0 && strcmp(l.rows[1].text, "cccc dddd") == 0);
        CHECK(l.rows[0].first && !l.rows[1].first && l.rows[1].y > l.rows[0].y);
    }
    layout_free(&l);
    md_free(&page);
    // A word longer than the row is broken between characters.
    l = lay("abcdefghijklmnopqrstuvwxyz", 100, &page);
    CHECK(l.count == 3 && strcmp(l.rows[0].text, "abcdefghij") == 0 && strcmp(l.rows[2].text, "uvwxyz") == 0);
    layout_free(&l);
    md_free(&page);
    // Never splits a character in two: "é" is two bytes, 20 wide.
    l = lay("\xC3\xA9\xC3\xA9\xC3\xA9\xC3\xA9", 50, &page);
    for (size_t i = 0; i < l.count; i++) CHECK(strlen(l.rows[i].text) % 2 == 0);
    layout_free(&l);
    md_free(&page);
    // A row narrower than one character still moves on.
    l = lay("abc", 1, &page);
    CHECK(l.count == 3);
    layout_free(&l);
    md_free(&page);
}

static void test_kinds(void) {
    Page page;
    Layout l = lay("# Title\n- item words here\n![x](a.png)\n```js\none\ntwo\n```\n---\n", 300, &page);
    // Title, item, picture, two code rows, rule.
    CHECK(l.count == 6);
    if (l.count == 6) {
        CHECK(l.rows[0].scale > 1.0f);
        CHECK(l.rows[1].x > 0);
        CHECK(l.rows[2].kind == ROW_MEDIA && l.rows[2].h == 300 * 300 / 400);
        CHECK(strcmp(l.rows[3].text, "one") == 0 && strcmp(l.rows[4].text, "two") == 0);
        CHECK(l.rows[5].kind == ROW_RULE);
        // Rows go down the page in order.
        for (size_t i = 1; i < l.count; i++) CHECK(l.rows[i].y >= l.rows[i - 1].y);
        CHECK(l.height > l.rows[5].y);
        CHECK(layout_row_at(&l, l.rows[3].y + 1) == 3);
    }
    layout_free(&l);
    md_free(&page);
    // An animation leaves room for its step's words.
    l = lay("```scalenote-animation\nid: abcdefgh\n```\n", 400, &page);
    CHECK(l.count == 1 && l.rows[0].h == 300 + layout_caption_height(1.0f));
    layout_free(&l);
    md_free(&page);
    // Empty page.
    l = lay("", 300, &page);
    CHECK(l.count == 0 && l.height > 0);
    layout_free(&l);
    md_free(&page);
}

int main(void) {
    test_wrap();
    test_kinds();
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("layout tests passed\n");
    return 0;
}
