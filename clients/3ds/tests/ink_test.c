// Tests for the ink kept on the 3DS until the next sync (source/ink.c): strokes, undo, erasing,
// the text sent to the computer, and the file on the SD card, including damaged ones.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "canvas.h"
#include "check.h"
#include "ink.h"

int failures = 0;

static const char* PAGE = "Year 1/Biology.canvas.json";

static void strokes_undo_and_erase(void) {
    Ink ink = {0};
    Point line[3] = {{0, 0, 0.5f}, {10, 0, 0.5f}, {20, 0, 0.5f}};
    CHECK(ink_add(&ink, ITEM_PEN, 3, 4, line, 3));
    Point far = {100, 100, 0.5f};
    CHECK(ink_add(&ink, ITEM_HIGHLIGHTER, 0, 8, &far, 1));
    CHECK(ink.strokes.count == 2 && ink.points == 4);
    // Not accepted: no points, a bad colour, a bad width, a shape, a pressure that is not a number.
    CHECK(!ink_add(&ink, ITEM_PEN, 3, 4, line, 0));
    CHECK(!ink_add(&ink, ITEM_PEN, 99, 4, line, 3));
    CHECK(!ink_add(&ink, ITEM_PEN, 3, 0, line, 3));
    CHECK(!ink_add(&ink, ITEM_PEN, 3, 101, line, 3));
    CHECK(!ink_add(&ink, ITEM_SHAPE, 3, 4, line, 3));
    CHECK(ink.strokes.count == 2);
    Point odd = {1, 1, 7.0f};
    CHECK(ink_add(&ink, ITEM_PEN, 3, 4, &odd, 1) && ink.strokes.items[2].points[0].pressure == 0.5f);
    CHECK(ink_undo(&ink) && ink.strokes.count == 2);
    // The eraser takes a stroke it touches, not one it misses.
    CHECK(ink_erase_at(&ink, 5, 30, 4) == 0);
    CHECK(ink_erase_at(&ink, 5, 3, 4) == 1 && ink.strokes.count == 1 && ink.points == 1);
    CHECK(ink_undo(&ink) && !ink_undo(&ink) && ink.points == 0);
    // The limits.
    Point many[INK_MAX_POINTS_PER_STROKE + 1];
    memset(many, 0, sizeof many);
    CHECK(!ink_add(&ink, ITEM_PEN, 3, 4, many, INK_MAX_POINTS_PER_STROKE + 1));
    CHECK(ink_add(&ink, ITEM_PEN, 3, 4, many, INK_MAX_POINTS_PER_STROKE));
    ink_free(&ink);
    for (int i = 0; i < INK_MAX_STROKES + 5; i++) ink_add(&ink, ITEM_PEN, 3, 4, line, 1);
    CHECK(ink.strokes.count == INK_MAX_STROKES);
    ink_free(&ink);
}

static void the_text_sent_reads_back_as_a_drawing(void) {
    Ink ink = {0};
    Point line[2] = {{1.25f, 2.5f, 0.5f}, {3, 4, 0.5f}};
    CHECK(ink_add(&ink, ITEM_PEN, 8, 4, line, 2));
    CHECK(ink_add(&ink, ITEM_HIGHLIGHTER, 0, 8, line, 2));
    size_t length;
    char* body = ink_body(&ink, &length);
    CHECK(body && strlen(body) == length);
    if (body) {
        // Exactly what the computer's reader expects (tool, color by name, width, points).
        CHECK(strstr(body, "{\"tool\":\"pen\",\"color\":\"blue\",\"width\":4.0,\"points\":[[1.25,2.50,0.50],[3.00,4.00,0.50]]}"));
        CHECK(strstr(body, "\"tool\":\"highlighter\",\"color\":\"yellow\""));
        Drawing drawing;
        CHECK(canvas_parse(body, length, &drawing) && drawing.items.count == 2 && !drawing.partial);
        canvas_free(&drawing);
    }
    free(body);
    Ink empty = {0};
    CHECK(ink_body(&empty, &length) == NULL);
    ink_free(&ink);
}

static void ink_waits_on_the_card_until_it_is_forgotten(void) {
    Ink ink = {0};
    Point line[2] = {{1, 2, 0.5f}, {3, 4, 0.5f}};
    CHECK(ink_add(&ink, ITEM_PEN, 1, 2, line, 2));
    CHECK(ink_save(PAGE, &ink));
    Ink back;
    CHECK(ink_load(PAGE, &back) && back.strokes.count == 1 && back.points == 2 && back.strokes.items[0].colour == 1);
    ink_free(&back);
    char paths[4][INK_PATH_MAX];
    CHECK(ink_waiting(paths, 4) == 1 && strcmp(paths[0], PAGE) == 0);
    // Another page has its own file, and nothing waits for a page with none.
    CHECK(ink_load("Other.canvas.json", &back) && back.strokes.count == 0);
    ink_free(&back);
    CHECK(ink_save("Other.canvas.json", &ink) && ink_waiting(paths, 4) == 2);
    ink_forget("Other.canvas.json");
    // Saving with nothing left removes the file.
    Ink none = {0};
    CHECK(ink_save(PAGE, &none) && ink_waiting(paths, 4) == 0);
    // A path that is not a drawing's is never used.
    CHECK(!ink_save("../out.canvas.json", &ink) && !ink_save("Notes.md", &ink) && !ink_load("a//b.canvas.json", &back));
    ink_free(&ink);
}

static void damaged_files_give_nothing(void) {
    char file[1024];
    Ink ink = {0};
    Point dot = {1, 1, 0.5f};
    CHECK(ink_add(&ink, ITEM_PEN, 1, 2, &dot, 1) && ink_save(PAGE, &ink));
    char paths[2][INK_PATH_MAX];
    CHECK(ink_waiting(paths, 2) == 1);
    // Find the file and damage it in turn.
    snprintf(file, sizeof file, "ls %s/*.txt > %s/list.out", INK_ROOT, INK_ROOT);
    CHECK(system(file) == 0);
    snprintf(file, sizeof file, "%s/list.out", INK_ROOT);
    FILE* list = fopen(file, "r");
    char name[1024] = "";
    CHECK(list && fgets(name, sizeof name, list));
    if (list) fclose(list);
    remove(file);
    name[strcspn(name, "\n")] = '\0';
    const char* bad[] = {
        "", "scalenote-3ds-ink 2\nYear 1/Biology.canvas.json\n{\"format\":2,\"items\":[]}",
        "scalenote-3ds-ink 1\nOther.canvas.json\n{\"format\":2,\"items\":[{\"tool\":\"pen\",\"color\":\"red\",\"width\":2,\"points\":[[0,0,0.5]]}]}",
        "scalenote-3ds-ink 1\nYear 1/Biology.canvas.json\nnot json",
        "scalenote-3ds-ink 1\n../x.canvas.json\n{}", "scalenote-3ds-ink 1\nYear 1/Biology.canvas.json",
    };
    for (size_t i = 0; i < sizeof bad / sizeof *bad; i++) {
        FILE* out = fopen(name, "wb");
        CHECK(out != NULL);
        if (out) { fputs(bad[i], out); fclose(out); }
        Ink read;
        bool loaded = ink_load(PAGE, &read);
        CHECK(read.strokes.count == 0);
        CHECK(!loaded || i == 0 || read.strokes.count == 0);
        ink_free(&read);
    }
    ink_forget(PAGE);
    ink_free(&ink);
}

int main(void) {
    strokes_undo_and_erase();
    the_text_sent_reads_back_as_a_drawing();
    ink_waits_on_the_card_until_it_is_forgotten();
    damaged_files_give_nothing();
    printf("ink: %s\n", failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
