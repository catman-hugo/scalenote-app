// Opens every page of the sample notes folder (sample/vault) the way the app does, so the sample
// that comes with each release is known to work: its pages, drawing, animation and picture.
#include <stdlib.h>
#include <string.h>

#include "canvas.h"
#include "check.h"
#include "layout.h"
#include "markdown.h"
#include "picture.h"
#include "vault.h"

int failures = 0;

static float measure(void* context, const char* text, float scale) {
    (void)context;
    return (float)strlen(text) * 12.0f * scale;
}

static void open_page(const char* folder, const char* name) {
    char path[VAULT_MAX_PATH];
    snprintf(path, sizeof path, "%s/%s%s%s", VAULT_ROOT, folder, *folder ? "/" : "", name);
    size_t length = 0;
    char* text = vault_read(path, 2 * 1024 * 1024, &length);
    CHECK(text != NULL);
    if (!text) return;
    Page page;
    CHECK(md_parse(text, length, &page));
    free(text);
    Measures m = {measure, NULL, NULL};
    Layout layout;
    CHECK(layout_page(&page, 300, 0.5f, &m, &layout) && layout.count > 3);
    // Every drawing block names something in the page's drawing, and every picture exists.
    char drawing_path[VAULT_MAX_PATH + 16];
    snprintf(drawing_path, sizeof drawing_path, "%.*s.canvas.json", (int)(strlen(path) - 3), path);
    char* drawing_text = vault_read(drawing_path, CANVAS_FILE_LIMIT, &length);
    Drawing drawing = {0};
    bool has_drawing = drawing_text && canvas_parse(drawing_text, length, &drawing);
    free(drawing_text);
    if (has_drawing) CHECK(!drawing.partial);
    for (size_t i = 0; i < page.count; i++) {
        const Block* b = &page.blocks[i];
        if (b->kind == BLOCK_CANVAS) CHECK(has_drawing && canvas_frame(&drawing, b->id));
        if (b->kind == BLOCK_ANIMATION) CHECK(has_drawing && canvas_animation(&drawing, b->id) && canvas_animation(&drawing, b->id)->step_count == 6);
        if (b->kind == BLOCK_IMAGE) {
            char picture[VAULT_MAX_PATH];
            snprintf(picture, sizeof picture, "%s/%s", VAULT_ROOT, b->path);
            char* bytes = vault_read(picture, PICTURE_FILE_LIMIT, &length);
            Pixels pixels;
            CHECK(bytes && picture_decode((unsigned char*)bytes, length, 512, 1024, &pixels) && pixels.width == 512);
            pixels_free(&pixels);
            free(bytes);
        }
    }
    if (has_drawing) canvas_free(&drawing);
    layout_free(&layout);
    md_free(&page);
}

int main(void) {
    Entry* entries = calloc(VAULT_MAX_ENTRIES, sizeof *entries);
    FolderLooks* looks = looks_load(VAULT_ROOT);
    size_t n = vault_list(VAULT_ROOT, "", looks, entries, VAULT_MAX_ENTRIES);
    CHECK(n == 2 && entries[0].kind == ENTRY_FOLDER && entries[0].style == STYLE_NOTEBOOK && entries[0].colour == 0);
    open_page("", "Welcome.md");
    open_page("Examples", "Drawing and animation.md");
    looks_free(looks);
    free(entries);
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("sample tests passed\n");
    return 0;
}
