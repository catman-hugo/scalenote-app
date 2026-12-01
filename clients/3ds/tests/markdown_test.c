// Tests for reading a page's markdown (source/markdown.c) and the text helpers.
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "markdown.h"
#include "text.h"

int failures = 0;

static void inline_is(const char* line, const char* want) {
    char* got = md_inline(line, strlen(line));
    if (!got || strcmp(got, want) != 0) {
        printf("FAIL inline: \"%s\" gave \"%s\", wanted \"%s\"\n", line, got ? got : "(null)", want);
        failures++;
    }
    free(got);
}

static void test_inline(void) {
    inline_is("plain words", "plain words");
    inline_is("**bold** and *it* and `code`", "bold and it and code");
    inline_is("see [[Cells]] and [[Cells#Wall|the wall]]", "see Cells and the wall");
    inline_is("a [link](https://example.local) here", "a link here");
    inline_is("snake_case_name stays", "snake_case_name stays");
    inline_is("_word_ is emphasis", "word is emphasis");
    inline_is("<span class=\"sn-text-red\">red</span> words", "red words");
    inline_is("a note[^1].", "a note[1].");
    inline_is("\\*not bold\\*", "*not bold*");
    inline_is("2 * 3 = 6", "2 * 3 = 6");
    inline_is("~~gone~~ ==marked==", "gone marked");
    inline_is("$x^2$ stays", "$x^2$ stays");
}

static Page parse(const char* text) {
    Page page;
    CHECK(md_parse(text, strlen(text), &page));
    return page;
}

static void test_blocks(void) {
    Page page = parse(
        "---\ntags: [a]\n---\n"
        "# Cells\n"
        "First line of a\nparagraph.\n"
        "\n"
        "- one\n"
        "  - two\n"
        "1. first\n"
        "- [ ] to do\n"
        "- [x] done\n"
        "> quoted *words*\n"
        "> [!note] A callout\n"
        "---\n"
        "| A | B |\n|---|---|\n| 1 | 2 |\n"
        "![slide](attachments/page%201.jpg)\n"
        "![[photo.png|300]]\n"
        "```scalenote-canvas\nid: abc123def\n```\n"
        "```scalenote-animation\nid: k3j9x2ab\nshow: loop\nfps: 4\n```\n"
        "```js\nlet a = 1;\nlet b = 2;\n```\n"
        "$$\n\\frac{a}{b}\n$$\n"
        "#tag at the start\n");
    BlockKind want[] = {BLOCK_HEADING, BLOCK_TEXT, BLOCK_EMPTY, BLOCK_BULLET, BLOCK_BULLET, BLOCK_BULLET, BLOCK_BULLET, BLOCK_BULLET,
                        BLOCK_QUOTE, BLOCK_QUOTE, BLOCK_RULE, BLOCK_TEXT, BLOCK_TEXT, BLOCK_IMAGE, BLOCK_IMAGE, BLOCK_CANVAS,
                        BLOCK_ANIMATION, BLOCK_CODE, BLOCK_CODE, BLOCK_TEXT};
    size_t n = sizeof want / sizeof want[0];
    CHECK(page.count == n);
    for (size_t i = 0; i < n && i < page.count; i++) {
        if (page.blocks[i].kind != want[i]) {
            printf("FAIL block %zu is kind %d, wanted %d\n", i, page.blocks[i].kind, want[i]);
            failures++;
        }
    }
    if (page.count == n) {
        Block* b = page.blocks;
        CHECK(b[0].level == 1 && strcmp(b[0].text, "Cells") == 0);
        CHECK(strcmp(b[1].text, "First line of a paragraph.") == 0);
        CHECK(b[3].level == 0 && b[4].level == 1 && strcmp(b[4].text, "two") == 0);
        CHECK(strcmp(b[5].marker, "1.") == 0);
        CHECK(strcmp(b[6].marker, "[ ]") == 0 && strcmp(b[6].text, "to do") == 0);
        CHECK(strcmp(b[7].marker, "[x]") == 0);
        CHECK(strcmp(b[8].text, "quoted words") == 0);
        CHECK(strcmp(b[9].text, "A callout") == 0);
        CHECK(strcmp(b[11].text, "A  |  B") == 0 && strcmp(b[12].text, "1  |  2") == 0);
        CHECK(strcmp(b[13].path, "attachments/page 1.jpg") == 0);
        CHECK(strcmp(b[14].path, "photo.png") == 0);
        CHECK(strcmp(b[15].id, "abc123def") == 0);
        CHECK(strcmp(b[16].id, "k3j9x2ab") == 0 && b[16].show == SHOW_LOOP && b[16].fps == 4.0f);
        CHECK(strcmp(b[17].text, "let a = 1;\nlet b = 2;") == 0);
        CHECK(strcmp(b[18].text, "\\frac{a}{b}") == 0);
        CHECK(strcmp(b[19].text, "#tag at the start") == 0);
    }
    md_free(&page);
}

static void test_odd_pages(void) {
    // An unclosed fence keeps its lines; a bad drawing id is shown as code, not lost.
    Page page = parse("```\nnever closed\nstill here");
    CHECK(page.count == 1 && page.blocks[0].kind == BLOCK_CODE && strcmp(page.blocks[0].text, "never closed\nstill here") == 0);
    md_free(&page);
    page = parse("```scalenote-canvas\nid: ../../x\n```\n");
    CHECK(page.count == 1 && page.blocks[0].kind == BLOCK_CODE);
    md_free(&page);
    page = parse("|a||||||||||||||||||||||||||||||b|\n");
    CHECK(page.count == 1);
    md_free(&page);
    page = parse("");
    CHECK(page.count == 0);
    md_free(&page);
    page = parse("\r\n\r\nWindows\r\nlines\r\n");
    CHECK(page.count == 1 && strcmp(page.blocks[0].text, "Windows lines") == 0);
    md_free(&page);
    // Only settings, never closed: shown as text rather than hiding the whole page.
    page = parse("---\nno end\n");
    CHECK(page.count >= 1);
    md_free(&page);
    // A huge paragraph is cut, not overflowed.
    size_t big = 300 * 1024;
    char* text = malloc(big + 1);
    memset(text, 'a', big);
    text[big] = '\0';
    page = parse(text);
    CHECK(page.count == 1 && strlen(page.blocks[0].text) < 64 * 1024);
    md_free(&page);
    free(text);
    // More blocks than the limit: the rest is left out, nothing breaks.
    size_t lines = MD_MAX_BLOCKS + 50;
    text = malloc(lines * 4 + 1);
    for (size_t i = 0; i < lines; i++) memcpy(text + i * 4, "# a\n", 4);
    text[lines * 4] = '\0';
    page = parse(text);
    CHECK(page.count == MD_MAX_BLOCKS);
    md_free(&page);
    free(text);
}

static void test_text(void) {
    char out[8];
    text_copy(out, sizeof out, "abc\xC3\xA9\xC3\xA9\xC3\xA9");  // é is two bytes
    CHECK(strcmp(out, "abc\xC3\xA9\xC3\xA9") == 0);
    CHECK(text_safe_path("School/Maths"));
    CHECK(!text_safe_path("../x") && !text_safe_path("a//b") && !text_safe_path("/a") && !text_safe_path("a\\b") && !text_safe_path(""));
    CHECK(text_compare_names("apple", "Banana") < 0 && text_compare_names("B", "a") > 0);
    CHECK(text_ends_with("Page.MD", ".md"));
    char path[64];
    // No "/" next to an empty part: the 3DS cannot open "vault//x" (0.7.9's empty list).
    CHECK(text_join(path, sizeof path, "sdmc:/vault", "") && strcmp(path, "sdmc:/vault") == 0);
    CHECK(text_join(path, sizeof path, "", "Year 1") && strcmp(path, "Year 1") == 0);
    CHECK(text_join(path, sizeof path, "sdmc:/vault", "Year 1") && strcmp(path, "sdmc:/vault/Year 1") == 0);
    CHECK(text_resolve(path, sizeof path, "School/Maths", "../attachments/a.png") && strcmp(path, "School/attachments/a.png") == 0);
    CHECK(text_resolve(path, sizeof path, "", "attachments/./a.png") && strcmp(path, "attachments/a.png") == 0);
    CHECK(!text_resolve(path, sizeof path, "School", "../../a.png"));
    CHECK(!text_resolve(path, sizeof path, "", "/etc/passwd"));
    CHECK(!text_resolve(path, sizeof path, "", ".."));
    CHECK(!text_resolve(path, 8, "", "attachments/long-name.png"));
}

int main(void) {
    test_inline();
    test_blocks();
    test_odd_pages();
    test_text();
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("markdown tests passed\n");
    return 0;
}
