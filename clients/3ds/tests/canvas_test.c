// Tests for reading drawings (source/canvas.c), folder looks (source/vault.c) and JSON strings.
#include <stdlib.h>
#include <string.h>

#include "canvas.h"
#include "check.h"
#include "json.h"
#include "vault.h"

int failures = 0;

static void test_drawing(void) {
    const char* text =
        "{\"format\":7,\"items\":[\n"
        "{\"tool\":\"pen\",\"color\":\"red\",\"width\":4,\"points\":[[0,0,0.5],[10,20,1]]},\n"
        "{\"tool\":\"highlighter\",\"color\":\"yellow\",\"width\":6,\"points\":[[1,1,0.5]]},\n"
        "{\"tool\":\"shape\",\"kind\":\"ellipse\",\"color\":\"blue\",\"width\":2,\"a\":[5,5],\"b\":[50,40]},\n"
        "{\"tool\":\"note\",\"color\":\"lime\",\"x\":100,\"y\":100,\"w\":120,\"h\":80,\"text\":\"Line one\\nline two \\u00e9\"},\n"
        "{\"tool\":\"pen\",\"color\":\"nosuch\",\"width\":4,\"points\":\"broken\"}\n"
        "],\"frames\":[{\"id\":\"abc123def\",\"x\":0,\"y\":0,\"w\":300,\"h\":200,\"label\":\"\"}],\n"
        "\"animations\":[{\"id\":\"k3j9x2ab\",\"x\":400,\"y\":0,\"w\":200,\"h\":100,\"label\":\"SRP\",\n"
        "\"background\":[{\"tool\":\"pen\",\"color\":\"ink\",\"width\":2,\"points\":[[0,0,0.5],[5,5,0.5]]}],\n"
        "\"steps\":[{\"id\":\"s1aaaaaa\",\"title\":\"One\",\"text\":\"first\",\"items\":[]},\n"
        "{\"id\":\"s2aaaaaa\",\"title\":\"Two\",\"text\":\"\",\"items\":[{\"tool\":\"pen\",\"color\":\"green\",\"width\":4,\"points\":[[1,2,0.3]]}]}]}]}";
    Drawing d;
    CHECK(canvas_parse(text, strlen(text), &d));
    CHECK(d.items.count == 4 && d.partial);
    if (d.items.count == 4) {
        CHECK(d.items.items[0].kind == ITEM_PEN && d.items.items[0].colour == 3 && d.items.items[0].count == 2);
        CHECK(d.items.items[0].points[1].y == 20 && d.items.items[0].points[1].pressure == 1);
        // The box around each item, which drawing uses to skip what is off screen.
        const Item* pen = &d.items.items[0];
        CHECK(pen->left == 0 && pen->top == 0 && pen->right == 10 && pen->bottom == 20);
        const Item* dot = &d.items.items[1];
        CHECK(dot->left == 1 && dot->right == 1 && dot->top == 1 && dot->bottom == 1);
        const Item* ellipse = &d.items.items[2];
        CHECK(ellipse->left < 5 && ellipse->right > 50 && ellipse->top < 5 && ellipse->bottom > 40);
        const Item* note = &d.items.items[3];
        CHECK(note->left == 100 && note->top == 100 && note->right == 220 && note->bottom == 180);
        CHECK(d.items.items[1].kind == ITEM_HIGHLIGHTER && d.items.items[1].colour == 0);
        CHECK(d.items.items[2].kind == ITEM_SHAPE && d.items.items[2].shape == SHAPE_ELLIPSE && d.items.items[2].bx == 50);
        CHECK(d.items.items[3].kind == ITEM_NOTE && strcmp(d.items.items[3].text, "Line one\nline two \xC3\xA9") == 0);
    }
    const Box* frame = canvas_frame(&d, "abc123def");
    CHECK(frame && frame->w == 300);
    CHECK(canvas_frame(&d, "missing1") == NULL);
    const Animation* a = canvas_animation(&d, "k3j9x2ab");
    CHECK(a && a->step_count == 2 && a->background.count == 1 && a->steps[1].items.count == 1 && strcmp(a->steps[0].title, "One") == 0);
    float x0, y0, x1, y1;
    CHECK(canvas_bounds(&d, &x0, &y0, &x1, &y1) && x0 == 0 && y1 == 180);
    canvas_free(&d);

    // Format 1: "strokes" instead of "items".
    const char* old = "{\"format\":1,\"strokes\":[{\"tool\":\"pen\",\"color\":\"ink\",\"width\":5,\"points\":[[1,1,0.5],[40,40,0.5]]}]}";
    CHECK(canvas_parse(old, strlen(old), &d) && d.items.count == 1 && d.items.items[0].colour == PEN_INK);
    canvas_free(&d);

    // True white (0.8.5) is the last pen colour and is drawn as pure white.
    const char* white = "{\"format\":2,\"items\":[{\"tool\":\"pen\",\"color\":\"white\",\"width\":4,\"points\":[[1,1,0.5],[9,9,0.5]]}]}";
    CHECK(canvas_parse(white, strlen(white), &d) && d.items.count == 1 && !d.partial && d.items.items[0].colour == PEN_COLOUR_COUNT - 1);
    CHECK(PEN_RGB[PEN_COLOUR_COUNT - 1] == 0xffffff);
    canvas_free(&d);

    // Not a drawing at all.
    CHECK(!canvas_parse("[1,2", 4, &d));
    CHECK(!canvas_parse("", 0, &d));
    CHECK(!canvas_parse("\"text\"", 6, &d));
    // A number too big or not a number is not a place.
    const char* bad = "{\"items\":[{\"tool\":\"pen\",\"color\":\"ink\",\"width\":4,\"points\":[[1e300,0,0.5]]},{\"tool\":\"shape\",\"kind\":\"rect\",\"a\":[true,0],\"b\":[1,1]}]}";
    CHECK(canvas_parse(bad, strlen(bad), &d) && d.items.count == 0 && d.partial);
    canvas_free(&d);
}

static void test_looks(void) {
    const char* text = "{\"format\":1,\"icons\":{\"School/Maths\":{\"style\":\"notebook\",\"colour\":\"blue\"},\"Art\":{\"style\":\"odd\",\"colour\":\"nope\"},\"X\":5}}";
    FolderLooks* looks = looks_from_text(text, strlen(text));
    FolderStyle style;
    int colour;
    looks_find(looks, "School/Maths", &style, &colour);
    CHECK(style == STYLE_NOTEBOOK && colour == 0);
    looks_find(looks, "Art", &style, &colour);
    CHECK(style == STYLE_FOLDER && colour == -1);
    looks_find(looks, "Nothing", &style, &colour);
    CHECK(style == STYLE_FOLDER && colour == -1);
    looks_free(looks);
    // A newer format is not read.
    const char* newer = "{\"format\":2,\"icons\":{\"A\":{\"style\":\"line\",\"colour\":\"red\"}}}";
    looks = looks_from_text(newer, strlen(newer));
    looks_find(looks, "A", &style, &colour);
    CHECK(style == STYLE_FOLDER && colour == -1);
    looks_free(looks);
    looks = looks_from_text("not json", 8);
    CHECK(looks != NULL);
    looks_free(looks);
}

static void test_strings(void) {
    const char* text = "[\"a\\\"b\\\\c\\u0041\\ud83d\\ude00\"]";
    Json json;
    CHECK(json_parse(&json, text, strlen(text), 10));
    char out[32];
    CHECK(json_string(&json, 1, out, sizeof out));
    CHECK(strcmp(out, "a\"b\\cA\xEF\xBF\xBD\xEF\xBF\xBD") == 0);
    char small[4];
    CHECK(json_string(&json, 1, small, sizeof small) && strlen(small) <= 3);
    json_free(&json);
    CHECK(!json_parse(&json, "[1,2,3]", 7, 2));  // more values than allowed
}

int main(void) {
    test_drawing();
    test_looks();
    test_strings();
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("canvas tests passed\n");
    return 0;
}
