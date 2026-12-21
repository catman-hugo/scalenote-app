// The ScaleNote app for the 3DS family (0.7.8). It reads the notes folder kept on the SD card, in
// the same folders as on the laptop: a list of folders and pages on the bottom screen, and a page
// that runs over both screens, top then bottom, like one tall column. Pictures, drawing regions
// and animations are shown in the text; A or a tap opens one on its own to look closer.
//
// Drawing is done with citro2d, devkitPro's 2D library for the 3DS, with the system's own font.
// The notes are only read here; sync (0.8.0) writes them. The app can update itself (0.8.1).

#include <3ds.h>
#include <citro2d.h>
#include <malloc.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "canvas.h"
#include "draw.h"
#include "layout.h"
#include "markdown.h"
#include "picture.h"
#include "../vendor/monocypher.h"
#include "qrscan.h"
#include "sync.h"
#include "text.h"
#include "texts.h"
#include "updater.h"
#include "vault.h"
#include "version.h"
#include "write.h"

// The colours of ScaleNote's light theme (web/style.css), so the 3DS looks like the other apps.
#define COLOUR_BG C2D_Color32(0xf9, 0xf7, 0xf4, 0xff)
#define COLOUR_SIDE C2D_Color32(0xe8, 0xe5, 0xe1, 0xff)
#define COLOUR_TEXT C2D_Color32(0x1a, 0x18, 0x16, 0xff)
#define COLOUR_SOFT C2D_Color32(0x5c, 0x58, 0x54, 0xff)
#define COLOUR_ACCENT C2D_Color32(0x80, 0x5c, 0x29, 0xff)
#define COLOUR_LINE C2D_Color32(0xcc, 0xcb, 0xc8, 0xff)
#define COLOUR_CODE C2D_Color32(0xef, 0xec, 0xe8, 0xff)

#define TOP_WIDTH 400.0f
#define BOTTOM_WIDTH 320.0f
#define SCREEN_HEIGHT 240.0f
#define MARGIN 10.0f
// The page is one column as wide as the bottom screen, so it runs on from the top screen to the
// bottom one without a jump; on the wider top screen it sits in the middle.
#define COLUMN (BOTTOM_WIDTH - 2 * MARGIN)
#define TOP_LEFT ((TOP_WIDTH - BOTTOM_WIDTH) / 2 + MARGIN)
#define LIST_ROW 26.0f
#define LIST_TOP 26.0f
#define LIST_ROWS 7
#define MAX_OBJECTS 12000      // citro2d pieces per frame
#define DRAW_BUDGET 9000       // of which drawings may use this many
#define MAX_TEXTURES 6         // pictures kept in memory at once
#define PAGE_FILE_LIMIT (2 * 1024 * 1024)
#define PAD_DEAD 24            // the circle pad sends small values at rest; below this is no push
// The switch button, in the bottom right corner of the bottom screen.
#define SWITCH_W 84.0f
#define SWITCH_H 22.0f
#define SWITCH_X (BOTTOM_WIDTH - SWITCH_W - 6.0f)
#define SWITCH_Y (SCREEN_HEIGHT - SWITCH_H - 6.0f)
#define TAP_SLACK 6            // a touch that moves less than this is a tap, not a drag

static const float SIZES[] = {0.42f, 0.5f, 0.6f, 0.72f, 0.86f};
#define SIZE_COUNT (int)(sizeof SIZES / sizeof SIZES[0])
#define SIZE_NORMAL 1

typedef enum { MODE_LIST, MODE_PAGE, MODE_VIEW, MODE_SETTINGS, MODE_ABOUT, MODE_SYNC, MODE_SCAN, MODE_UPDATE, MODE_WRITE } Mode;

// What is known about a picture, drawing region or animation block of the open page.
typedef struct {
    bool sized, unusable;
    float width, height;     // its own size (pixels, or sheet units for drawings)
    Picture picture;         // pictures only, loaded when on screen
    unsigned long used;      // the frame it was last on screen, to know which to let go
    int step;                // animations: the step shown
    u64 step_time;           // when the step was last moved on
    char resolved[VAULT_MAX_PATH];
} Media;

typedef struct {
    // The list.
    char folder[VAULT_MAX_PATH];
    Entry* entries;
    size_t count, selected, first_row;
    FolderLooks* looks;
    // The open page.
    char page_folder[VAULT_MAX_PATH];
    bool page_open;
    Page page;
    Layout layout;
    Drawing drawing;
    bool has_drawing;
    Media* media;
    int size_index;
    float scroll;
    bool failed;
    // Looking at one thing.
    int view_block;          // a media block, or -1 for the whole drawing
    float view_x, view_y, view_zoom;
    Picture view_picture;    // a sharper copy of a picture, for looking closer
    // Sync (0.8.0).
    Pairing pairing;
    bool paired;
    char sync_message[200];
    C3D_RenderTarget *top, *bottom;
    // Text.
    C2D_TextBuf text_buffer, measure_buffer;
    unsigned long frame;
    int textures;
} App;

static App app;
// Writing (0.9.1): the strokes waiting for the computer, shown with the page's drawing.
static Writing writing;
static Ink view_ink;  // the same strokes, while looking at the whole drawing
static bool view_ink_loaded;
static char canvas_path[INK_PATH_MAX];  // the open page's drawing, relative to the notes
static char page_name[VAULT_MAX_NAME];
// curl and Mbed TLS run on the main thread while an update downloads (the usual 32 KB is too little).
u32 __stacksize__ = 128 * 1024;

// ---- text ----

static float measure(void* context, const char* words, float scale) {
    (void)context;
    C2D_Text text;
    C2D_TextBufClear(app.measure_buffer);
    if (!C2D_TextParse(&text, app.measure_buffer, words)) return 0;
    float width = 0;
    C2D_TextGetDimensions(&text, scale, scale, &width, NULL);
    return width;
}

static void draw_text(const char* words, float x, float y, float scale, u32 colour, u32 flags) {
    C2D_Text text;
    if (!C2D_TextParse(&text, app.text_buffer, words)) return;
    C2D_TextOptimize(&text);
    C2D_DrawText(&text, C2D_WithColor | flags, x, y, 0.0f, scale, scale, colour);
}

static void draw_wrapped(const char* words, float x, float y, float scale, u32 colour, float width) {
    C2D_Text text;
    if (!C2D_TextParse(&text, app.text_buffer, words)) return;
    C2D_TextOptimize(&text);
    C2D_DrawText(&text, C2D_WithColor | C2D_WordWrap, x, y, 0.0f, scale, scale, colour, width);
}

// ---- the list ----

static void list_load(const char* folder) {
    char copy[VAULT_MAX_PATH];
    text_copy(copy, sizeof copy, folder);
    text_copy(app.folder, sizeof app.folder, copy);
    app.count = vault_list(VAULT_ROOT, app.folder, app.looks, app.entries, VAULT_MAX_ENTRIES);
    app.selected = 0;
    app.first_row = 0;
}

static void keep_selected_visible(void) {
    if (app.selected < app.first_row) app.first_row = app.selected;
    if (app.selected >= app.first_row + LIST_ROWS) app.first_row = app.selected - LIST_ROWS + 1;
}

static void list_up(void) {
    // Back to the folder above, with the folder we came from chosen.
    char from[VAULT_MAX_NAME];
    char above[VAULT_MAX_PATH];
    text_copy(above, sizeof above, app.folder);
    char* slash = strrchr(above, '/');
    text_copy(from, sizeof from, slash ? slash + 1 : above);
    if (slash) *slash = '\0';
    else above[0] = '\0';
    list_load(above);
    for (size_t i = 0; i < app.count; i++) {
        if (app.entries[i].kind == ENTRY_FOLDER && strcmp(app.entries[i].name, from) == 0) app.selected = i;
    }
    keep_selected_visible();
}

static u32 entry_colour(const Entry* entry) {
    if (entry->colour < 0) return COLOUR_SOFT;
    unsigned rgb = VAULT_COLOURS[entry->colour].rgb;
    return C2D_Color32((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff, 0xff);
}

// The small icon in front of a name: the folder's style and colour, as on the laptop, or a page.
static void draw_icon(const Entry* entry, float x, float y) {
    u32 colour = entry_colour(entry);
    if (entry->kind == ENTRY_PAGE) {
        C2D_DrawRectSolid(x + 2, y, 0, 12, 16, COLOUR_SOFT);
        C2D_DrawRectSolid(x + 3, y + 1, 0, 10, 14, COLOUR_BG);
        C2D_DrawRectSolid(x + 5, y + 5, 0, 6, 1, COLOUR_SOFT);
        C2D_DrawRectSolid(x + 5, y + 8, 0, 6, 1, COLOUR_SOFT);
        C2D_DrawRectSolid(x + 5, y + 11, 0, 4, 1, COLOUR_SOFT);
        return;
    }
    switch (entry->style) {
        case STYLE_NOTEBOOK:
            C2D_DrawRectSolid(x + 1, y, 0, 14, 16, colour);
            C2D_DrawRectSolid(x + 4, y, 0, 1, 16, COLOUR_BG);
            break;
        case STYLE_LINE:
            C2D_DrawRectSolid(x + 6, y, 0, 4, 16, colour);
            break;
        case STYLE_FOLDER:
            C2D_DrawRectSolid(x, y + 1, 0, 7, 3, colour);
            C2D_DrawRectSolid(x, y + 3, 0, 16, 12, colour);
            break;
    }
}

static void draw_list_top(void) {
    draw_text(S_APP_NAME, TOP_WIDTH / 2, 40.0f, 1.0f, COLOUR_ACCENT, C2D_AlignCenter);
    char line[64];
    snprintf(line, sizeof line, S_VERSION, SCALENOTE_VERSION);
    draw_text(line, TOP_WIDTH / 2, 80.0f, 0.5f, COLOUR_SOFT, C2D_AlignCenter);
    if (updater_state() == CHECK_NEWER) {
        snprintf(line, sizeof line, S_UPDATE_NOTICE, updater_release()->version);
        draw_text(line, TOP_WIDTH / 2, 100.0f, 0.45f, COLOUR_ACCENT, C2D_AlignCenter);
    }
    // Where we are, and what is chosen.
    draw_wrapped(app.folder[0] ? app.folder : S_TOP_FOLDER, MARGIN * 2, 126.0f, 0.55f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
    if (app.count) {
        const Entry* entry = &app.entries[app.selected];
        draw_text(entry->kind == ENTRY_FOLDER ? S_FOLDER_KIND : S_PAGE_KIND, MARGIN * 2, 170.0f, 0.45f, COLOUR_SOFT, 0);
        draw_wrapped(entry->title, MARGIN * 2, 186.0f, 0.6f, COLOUR_ACCENT, TOP_WIDTH - 4 * MARGIN);
    }
}

static void draw_list_bottom(void) {
    char line[64];
    if (app.count == 0) {
        draw_text(app.folder[0] ? S_EMPTY_FOLDER : S_EMPTY, 16.0f, 24.0f, 0.6f, COLOUR_TEXT, 0);
        if (!app.folder[0]) draw_wrapped(S_EMPTY_HINT, 16.0f, 56.0f, 0.5f, COLOUR_SOFT, BOTTOM_WIDTH - 32.0f);
    } else {
        if (app.count == 1) snprintf(line, sizeof line, "%s", S_COUNT_ONE);
        else snprintf(line, sizeof line, S_COUNT, (unsigned)app.count);
        draw_text(line, MARGIN, 5.0f, 0.45f, COLOUR_SOFT, 0);
        for (size_t row = app.first_row; row < app.count && row < app.first_row + LIST_ROWS; row++) {
            float y = LIST_TOP + (float)(row - app.first_row) * LIST_ROW;
            const Entry* entry = &app.entries[row];
            if (row == app.selected) C2D_DrawRectSolid(0, y, 0, BOTTOM_WIDTH, LIST_ROW, COLOUR_SIDE);
            draw_icon(entry, MARGIN, y + 5);
            draw_text(entry->title, MARGIN + 24, y + 5, 0.55f, row == app.selected ? COLOUR_ACCENT : COLOUR_TEXT, 0);
            C2D_DrawRectSolid(MARGIN, y + LIST_ROW - 1, 0, BOTTOM_WIDTH - 2 * MARGIN, 1, COLOUR_LINE);
        }
    }
    draw_text(S_LIST_HINT, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
}

// ---- the open page ----

static bool is_pdf(const char* path) {
    return text_ends_with(path, ".pdf");
}

// Finds the picture a page names: from the page's folder, from the top of the notes folder, and
// for ![[name]] in the attachments folder. The path may not lead outside the notes folder.
static bool find_picture(const char* written, char* out, size_t size) {
    const char* bases[3] = {app.page_folder, "", "attachments"};
    for (int i = 0; i < 3; i++) {
        char relative[VAULT_MAX_PATH], full[VAULT_MAX_PATH];
        if (!text_resolve(relative, sizeof relative, bases[i], written)) continue;
        if (!text_join(full, sizeof full, VAULT_ROOT, relative)) continue;
        FILE* file = fopen(full, "rb");
        if (file) {
            fclose(file);
            text_copy(out, size, full);
            return true;
        }
    }
    return false;
}

// The size of a picture from the start of its file, without reading all of it. The size is
// near the start in almost every file, so this reads 4 KB first and more only when needed. Reading
// 256 KB of each of a page's 29 slides made opening it take many seconds on the 3DS (0.7.10).
static bool picture_file_size(const char* path, float* width, float* height) {
    FILE* file = fopen(path, "rb");
    if (!file) return false;
    static unsigned char head[256 * 1024];
    static const size_t steps[3] = {4 * 1024, 64 * 1024, sizeof head};
    size_t got = 0;
    int w = 0, h = 0;
    bool found = false;
    for (int i = 0; i < 3 && !found; i++) {
        got += fread(head + got, 1, steps[i] - got, file);
        found = picture_size(head, got, &w, &h);
        if (got < steps[i]) break;  // the whole file is read
    }
    fclose(file);
    if (!found) return false;
    *width = (float)w;
    *height = (float)h;
    return true;
}

static bool media_size(void* context, int block, float* width, float* height) {
    (void)context;
    Media* m = &app.media[block];
    const Block* b = &app.page.blocks[block];
    if (!m->sized) {
        m->sized = true;
        m->unusable = true;
        if (b->kind == BLOCK_IMAGE && !is_pdf(b->path) && find_picture(b->path, m->resolved, sizeof m->resolved)) {
            m->unusable = !picture_file_size(m->resolved, &m->width, &m->height);
        } else if (b->kind == BLOCK_CANVAS && app.has_drawing) {
            const Box* box = canvas_frame(&app.drawing, b->id);
            if (box) { m->width = box->w; m->height = box->h; m->unusable = false; }
        } else if (b->kind == BLOCK_ANIMATION && app.has_drawing) {
            const Animation* a = canvas_animation(&app.drawing, b->id);
            if (a && a->step_count > 0) { m->width = a->box.w; m->height = a->box.h; m->unusable = false; }
        }
    }
    *width = m->width;
    *height = m->height;
    return !m->unusable;
}

static void free_textures(void) {
    if (!app.media) return;
    for (size_t i = 0; i < app.page.count; i++) {
        if (app.media[i].picture.loaded) picture_free(&app.media[i].picture);
    }
    app.textures = 0;
}

static void page_close(void) {
    free_textures();
    if (app.view_picture.loaded) picture_free(&app.view_picture);
    free(app.media);
    app.media = NULL;
    layout_free(&app.layout);
    md_free(&app.page);
    if (app.has_drawing) canvas_free(&app.drawing);
    app.has_drawing = false;
    app.page_open = false;
}

static void relayout(void) {
    // Keep the block at the top of the screen at the top after the text size changes.
    int anchor_block = app.layout.count ? app.layout.rows[layout_row_at(&app.layout, app.scroll)].block : 0;
    layout_free(&app.layout);
    Measures measures = {measure, media_size, NULL};
    if (!layout_page(&app.page, COLUMN, SIZES[app.size_index], &measures, &app.layout)) {
        app.failed = true;
        return;
    }
    app.scroll = 0;
    for (size_t i = 0; i < app.layout.count; i++) {
        if (app.layout.rows[i].block >= anchor_block) {
            app.scroll = app.layout.rows[i].y - 4;
            break;
        }
    }
}

static void page_open(const char* folder, const char* name) {
    page_close();
    text_copy(app.page_folder, sizeof app.page_folder, folder);
    text_copy(page_name, sizeof page_name, name);
    app.page_open = true;
    app.failed = true;
    app.scroll = 0;
    char relative[VAULT_MAX_PATH], path[VAULT_MAX_PATH];
    if (!text_join(relative, sizeof relative, folder, name) || !text_join(path, sizeof path, VAULT_ROOT, relative)) return;
    // The drawing's path for writing: "Year 1/Biology.md" has "Year 1/Biology.canvas.json".
    size_t relative_length = strlen(relative);
    char drawing_relative[VAULT_MAX_PATH + 16];
    snprintf(drawing_relative, sizeof drawing_relative, "%.*s.canvas.json", (int)(relative_length - 3), relative);
    if (strlen(drawing_relative) < sizeof canvas_path) text_copy(canvas_path, sizeof canvas_path, drawing_relative);
    else canvas_path[0] = '\0';
    size_t length = 0;
    char* text = vault_read(path, PAGE_FILE_LIMIT, &length);
    if (!text) return;
    bool ok = md_parse(text, length, &app.page);
    free(text);
    if (!ok) return;
    // The page's drawing sits next to it: "Name.md" has "Name.canvas.json".
    size_t base = strlen(path) - 3;
    char drawing_path[VAULT_MAX_PATH + 16];
    snprintf(drawing_path, sizeof drawing_path, "%.*s.canvas.json", (int)base, path);
    char* drawing = vault_read(drawing_path, CANVAS_FILE_LIMIT, &length);
    if (drawing) {
        app.has_drawing = canvas_parse(drawing, length, &app.drawing);
        free(drawing);
    }
    app.media = calloc(app.page.count ? app.page.count : 1, sizeof *app.media);
    if (!app.media) return;
    app.failed = false;
    relayout();
}

static float page_max_scroll(void) {
    float room = app.layout.height - 2 * SCREEN_HEIGHT;
    return room > 0 ? room : 0;
}

// Loads a picture that has come on screen, and lets go of the one off screen longest ago when
// too many are kept. One a frame, so scrolling stays smooth.
static bool loaded_this_frame;
static void need_picture(int block) {
    Media* m = &app.media[block];
    m->used = app.frame;
    if (m->picture.loaded || m->unusable || loaded_this_frame) return;
    loaded_this_frame = true;
    if (app.textures >= MAX_TEXTURES) {
        int oldest = -1;
        for (size_t i = 0; i < app.page.count; i++) {
            if (app.media[i].picture.loaded && (int)i != block && (oldest < 0 || app.media[i].used < app.media[oldest].used)) oldest = (int)i;
        }
        if (oldest >= 0) {
            picture_free(&app.media[oldest].picture);
            app.textures--;
        }
    }
    size_t length = 0;
    unsigned char* bytes = (unsigned char*)vault_read(m->resolved, PICTURE_FILE_LIMIT, &length);
    Pixels pixels;
    bool ok = bytes && picture_decode(bytes, length, 512, 1024, &pixels);
    free(bytes);
    if (ok) {
        ok = picture_upload(&pixels, &m->picture);
        pixels_free(&pixels);
    }
    if (ok) app.textures++;
    else m->unusable = true;
}

// The step an animation shows now; video and loop move on by themselves at their speed.
static int animation_step(int block, const Animation* a) {
    Media* m = &app.media[block];
    const Block* b = &app.page.blocks[block];
    if (m->step >= a->step_count) m->step = 0;
    if (b->show == SHOW_STEPS) return m->step;
    u64 now = osGetTime();
    if (m->step_time == 0) m->step_time = now;
    u64 every = (u64)(1000.0f / b->fps);
    while (now - m->step_time >= every) {
        m->step_time += every;
        if (m->step + 1 < a->step_count) m->step++;
        else if (b->show == SHOW_LOOP) m->step = 0;
        else { m->step_time = now; break; }  // a video stops at its last step
    }
    return m->step;
}

static void draw_animation(int block, const Animation* a, float x, float y, float w, float h, float base) {
    int step = animation_step(block, a);
    float scale = w / a->box.w;
    View view = {0, 0, x, y, scale, x, y, x + w, y + h, COLOUR_TEXT, app.text_buffer};
    C2D_DrawRectSolid(x, y, 0, w, 1, COLOUR_LINE);
    C2D_DrawRectSolid(x, y + h - 1, 0, w, 1, COLOUR_LINE);
    draw_items(&a->background, &view);
    draw_items(&a->steps[step].items, &view);
    // Under it: "Step 2 of 5" only when stepping by hand, then the step's title, or its words.
    char line[64];
    float at = y + h + 2;
    const Step* s = &a->steps[step];
    if (app.page.blocks[block].show == SHOW_STEPS) {
        snprintf(line, sizeof line, S_STEP, step + 1, a->step_count);
        draw_text(line, x, at, base * 0.85f, COLOUR_SOFT, 0);
        at += layout_row_height(base);
    }
    if (s->title[0]) draw_text(s->title, x, at, base, COLOUR_TEXT, 0);
    else if (s->text && s->text[0]) draw_text(s->text, x, at, base * 0.9f, COLOUR_SOFT, 0);
}

static void draw_media(const Row* row, float left, float top) {
    int block = row->block;
    const Block* b = &app.page.blocks[block];
    Media* m = &app.media[block];
    float y = top + row->y;
    float caption = b->kind == BLOCK_ANIMATION ? layout_caption_height(row->scale) : 0;
    float w = COLUMN, h = row->h - caption;
    if (m->unusable) {
        const char* message = b->kind == BLOCK_IMAGE ? (is_pdf(b->path) ? S_PDF : S_PICTURE_MISSING) : b->kind == BLOCK_CANVAS ? S_REGION_MISSING : S_ANIMATION_MISSING;
        draw_wrapped(message, left, y, row->scale * 0.9f, COLOUR_SOFT, COLUMN);
        return;
    }
    if (b->kind == BLOCK_IMAGE) {
        need_picture(block);
        if (m->picture.loaded) {
            float scale = w / (float)m->picture.width;
            C2D_DrawImageAt(m->picture.image, left, y, 0, NULL, scale, scale);
        } else {
            C2D_DrawRectSolid(left, y, 0, w, h, COLOUR_SIDE);
        }
    } else if (b->kind == BLOCK_CANVAS) {
        const Box* box = canvas_frame(&app.drawing, b->id);
        if (!box) return;
        View view = {box->x, box->y, left, y, w / box->w, left, y, left + w, y + h, COLOUR_TEXT, app.text_buffer};
        C2D_DrawRectSolid(left, y, 0, w, 1, COLOUR_LINE);
        C2D_DrawRectSolid(left, y + h - 1, 0, w, 1, COLOUR_LINE);
        draw_items(&app.drawing.items, &view);
    } else if (b->kind == BLOCK_ANIMATION) {
        const Animation* a = canvas_animation(&app.drawing, b->id);
        if (a) draw_animation(block, a, left, y, w, h, row->scale);
    }
}

static void draw_row(const Row* row, float left, float top) {
    const Block* b = &app.page.blocks[row->block];
    float y = top + row->y;
    if (row->kind == ROW_RULE) {
        C2D_DrawRectSolid(left, y + row->h / 2, 0, COLUMN, 1, COLOUR_LINE);
        return;
    }
    if (row->kind == ROW_MEDIA) {
        draw_media(row, left, top);
        return;
    }
    u32 colour = COLOUR_TEXT;
    if (b->kind == BLOCK_CODE) C2D_DrawRectSolid(left, y, 0, COLUMN, row->h, COLOUR_CODE);
    if (b->kind == BLOCK_QUOTE) {
        C2D_DrawRectSolid(left + 2, y, 0, 3, row->h, COLOUR_LINE);
        colour = COLOUR_SOFT;
    }
    if (b->kind == BLOCK_BULLET && row->first) {
        float mark = measure(NULL, b->marker, row->scale) + 8.0f * row->scale / 0.5f;
        draw_text(b->marker, left + row->x - mark, y, row->scale, COLOUR_SOFT, 0);
    }
    if (row->text && row->text[0]) draw_text(row->text, left + row->x, y, row->scale, colour, 0);
}

// Draws the rows that fall on one screen. `offset` is how far down the page this screen starts.
static void draw_page_part(float left, float offset, bool first_screen) {
    if (app.failed) {
        if (first_screen) draw_wrapped(S_PAGE_UNREADABLE, left, 20, 0.55f, COLOUR_TEXT, COLUMN);
        return;
    }
    if (app.layout.count == 0) return;
    // Start a little above, so a tall picture that began on the screen before is drawn too.
    size_t first = layout_row_at(&app.layout, offset);
    while (first > 0 && app.layout.rows[first - 1].kind == ROW_MEDIA && app.layout.rows[first - 1].y + app.layout.rows[first - 1].h > offset) first--;
    for (size_t i = first; i < app.layout.count; i++) {
        const Row* row = &app.layout.rows[i];
        if (row->y > offset + SCREEN_HEIGHT) break;
        draw_row(row, left, -offset);
    }
}

// The animation in steps that is most on screen, for D-pad left and right.
static int animation_on_screen(void) {
    int best = -1;
    float best_seen = 0;
    for (size_t i = 0; i < app.layout.count; i++) {
        const Row* row = &app.layout.rows[i];
        if (row->kind != ROW_MEDIA || app.page.blocks[row->block].kind != BLOCK_ANIMATION || app.media[row->block].unusable) continue;
        float top = row->y > app.scroll ? row->y : app.scroll;
        float bottom = row->y + row->h < app.scroll + 2 * SCREEN_HEIGHT ? row->y + row->h : app.scroll + 2 * SCREEN_HEIGHT;
        if (bottom - top > best_seen) {
            best_seen = bottom - top;
            best = row->block;
        }
    }
    return best;
}

// The picture, drawing or animation under a point of the page, or -1.
static int media_at(float page_y) {
    for (size_t i = 0; i < app.layout.count; i++) {
        const Row* row = &app.layout.rows[i];
        if (row->kind == ROW_MEDIA && page_y >= row->y && page_y < row->y + row->h && !app.media[row->block].unusable) return row->block;
    }
    return -1;
}

// The first picture, drawing or animation on the screens, for A.
static int media_on_screen(void) {
    for (size_t i = 0; i < app.layout.count; i++) {
        const Row* row = &app.layout.rows[i];
        if (row->y + row->h < app.scroll) continue;
        if (row->y > app.scroll + 2 * SCREEN_HEIGHT) break;
        if (row->kind == ROW_MEDIA && !app.media[row->block].unusable) return row->block;
    }
    return -1;
}

// Opens the page before or after this one in its folder (ZL, ZR).
static void neighbour_page(int direction) {
    size_t at = app.selected;
    while (true) {
        if (direction < 0 && at == 0) return;
        if (direction > 0 && at + 1 >= app.count) return;
        at = direction < 0 ? at - 1 : at + 1;
        if (app.entries[at].kind == ENTRY_PAGE) break;
    }
    app.selected = at;
    keep_selected_visible();
    page_open(app.folder, app.entries[at].name);
}

// The button that switches between a page's text and its drawing. It says which button does the
// same, so it also teaches the Y button. Solid, with a thin edge, so the text under it is hidden.
static void draw_switch(const char* label) {
    C2D_DrawRectSolid(SWITCH_X - 1, SWITCH_Y - 1, 0, SWITCH_W + 2, SWITCH_H + 2, COLOUR_LINE);
    C2D_DrawRectSolid(SWITCH_X, SWITCH_Y, 0, SWITCH_W, SWITCH_H, COLOUR_BG);
    draw_text(label, SWITCH_X + SWITCH_W / 2, SWITCH_Y + 4, 0.48f, COLOUR_TEXT, C2D_AlignCenter);
}

static bool on_switch(touchPosition t) {
    return t.px >= SWITCH_X && t.px <= SWITCH_X + SWITCH_W && t.py >= SWITCH_Y && t.py <= SWITCH_Y + SWITCH_H;
}

// The Write button, in the bottom left corner of the page's bottom screen.
#define WRITE_BTN_X 6.0f
static void draw_write_button(void) {
    C2D_DrawRectSolid(WRITE_BTN_X - 1, SWITCH_Y - 1, 0, SWITCH_W + 2, SWITCH_H + 2, COLOUR_LINE);
    C2D_DrawRectSolid(WRITE_BTN_X, SWITCH_Y, 0, SWITCH_W, SWITCH_H, COLOUR_BG);
    draw_text(S_WRITE_BUTTON, WRITE_BTN_X + SWITCH_W / 2, SWITCH_Y + 4, 0.48f, COLOUR_TEXT, C2D_AlignCenter);
}

static bool on_write_button(touchPosition t) {
    return t.px >= WRITE_BTN_X && t.px <= WRITE_BTN_X + SWITCH_W && t.py >= SWITCH_Y && t.py <= SWITCH_Y + SWITCH_H;
}

// ---- looking at one thing ----

static void view_open(int block) {
    app.view_block = block;
    app.view_zoom = 1.0f;
    app.view_x = 0;
    app.view_y = 0;
    if (app.view_picture.loaded) picture_free(&app.view_picture);
    if (view_ink_loaded) ink_free(&view_ink);
    view_ink_loaded = block < 0 && canvas_path[0] && ink_load(canvas_path, &view_ink);
    if (block >= 0 && app.page.blocks[block].kind == BLOCK_IMAGE) {
        // A sharper copy than the one in the text, for zooming in.
        size_t length = 0;
        unsigned char* bytes = (unsigned char*)vault_read(app.media[block].resolved, PICTURE_FILE_LIMIT, &length);
        Pixels pixels;
        if (bytes && picture_decode(bytes, length, PICTURE_MAX_SIDE, PICTURE_MAX_SIDE, &pixels)) {
            picture_upload(&pixels, &app.view_picture);
            pixels_free(&pixels);
        }
        free(bytes);
    }
}

// What is looked at: where it starts on the sheet and its size, in its own units.
static bool view_content(float* x, float* y, float* w, float* h) {
    int block = app.view_block;
    if (block < 0) {
        float x1, y1;
        if (!app.has_drawing || !canvas_bounds(&app.drawing, x, y, &x1, &y1)) return false;
        *x -= 20;
        *y -= 20;
        *w = x1 - *x + 20;
        *h = y1 - *y + 20;
        return true;
    }
    const Block* b = &app.page.blocks[block];
    if (b->kind == BLOCK_IMAGE) {
        if (!app.view_picture.loaded) return false;
        *x = 0;
        *y = 0;
        *w = (float)app.view_picture.width;
        *h = (float)app.view_picture.height;
        return true;
    }
    const Animation* a = b->kind == BLOCK_ANIMATION ? canvas_animation(&app.drawing, b->id) : NULL;
    const Box* box = a ? &a->box : b->kind == BLOCK_CANVAS ? canvas_frame(&app.drawing, b->id) : NULL;
    if (!box) return false;
    // An animation's items are placed from its own corner; a region's are on the sheet.
    *x = a ? 0 : box->x;
    *y = a ? 0 : box->y;
    *w = box->w;
    *h = box->h;
    return true;
}

static void draw_view_top(void) {
    float x, y, w, h;
    if (!view_content(&x, &y, &w, &h)) {
        draw_text(S_NO_DRAWING, TOP_WIDTH / 2, 100, 0.6f, COLOUR_SOFT, C2D_AlignCenter);
        return;
    }
    // At zoom 1 it fits the top screen; view_x and view_y are how far it has been moved.
    float fit = fminf(TOP_WIDTH / w, SCREEN_HEIGHT / h);
    float scale = fit * app.view_zoom;
    float left = (TOP_WIDTH - w * scale) / 2 - app.view_x;
    float top = (SCREEN_HEIGHT - h * scale) / 2 - app.view_y;
    int block = app.view_block;
    if (block >= 0 && app.page.blocks[block].kind == BLOCK_IMAGE) {
        C2D_DrawImageAt(app.view_picture.image, left, top, 0, NULL, scale, scale);
        return;
    }
    View view = {x, y, left, top, scale, 0, 0, TOP_WIDTH, SCREEN_HEIGHT, COLOUR_TEXT, app.text_buffer};
    if (block >= 0 && app.page.blocks[block].kind == BLOCK_ANIMATION) {
        const Animation* a = canvas_animation(&app.drawing, app.page.blocks[block].id);
        int step = animation_step(block, a);
        draw_items(&a->background, &view);
        draw_items(&a->steps[step].items, &view);
        return;
    }
    draw_items(&app.drawing.items, &view);
    if (view_ink_loaded) draw_items(&view_ink.strokes, &view);
}

static void draw_view_bottom(void) {
    int block = app.view_block;
    if (block >= 0 && app.page.blocks[block].kind == BLOCK_ANIMATION) {
        const Animation* a = canvas_animation(&app.drawing, app.page.blocks[block].id);
        if (a) {
            int step = animation_step(block, a);
            char line[64];
            snprintf(line, sizeof line, S_STEP, step + 1, a->step_count);
            draw_text(line, MARGIN, MARGIN, 0.5f, COLOUR_SOFT, 0);
            if (a->steps[step].title[0]) draw_wrapped(a->steps[step].title, MARGIN, 34, 0.55f, COLOUR_TEXT, BOTTOM_WIDTH - 2 * MARGIN);
            if (a->steps[step].text) draw_wrapped(a->steps[step].text, MARGIN, 60, 0.48f, COLOUR_SOFT, BOTTOM_WIDTH - 2 * MARGIN);
        }
    }
    if (block < 0 && app.has_drawing && app.drawing.partial) draw_wrapped(S_DRAWING_PARTIAL, MARGIN, 150, 0.45f, COLOUR_SOFT, BOTTOM_WIDTH - 2 * MARGIN);
    draw_text(S_VIEW_HINT, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
    if (block < 0) draw_switch(S_TO_TEXT);
}

// ---- writing (0.9.1) ----

// Opens the page's drawing for writing. False when the page has no path a drawing can have.
static bool write_start(void) {
    if (!canvas_path[0] || !write_open(&writing, canvas_path)) return false;
    // Start where the drawing starts, or at the top left of an empty sheet.
    float x0, y0, x1, y1;
    if (app.has_drawing && canvas_bounds(&app.drawing, &x0, &y0, &x1, &y1)) {
        writing.x = x0 - 10;
        writing.y = y0 - 10;
    }
    return true;
}

static void grow_box(float x, float y, float* x0, float* y0, float* x1, float* y1) {
    if (x < *x0) *x0 = x;
    if (y < *y0) *y0 = y;
    if (x > *x1) *x1 = x;
    if (y > *y1) *y1 = y;
}

// The top screen shows the whole sheet, with a frame round the part the bottom screen shows.
static void draw_write_top(void) {
    float x0 = writing.x, y0 = writing.y, x1 = writing.x + BOTTOM_WIDTH, y1 = writing.y + SCREEN_HEIGHT;
    float bx0, by0, bx1, by1;
    if (app.has_drawing && canvas_bounds(&app.drawing, &bx0, &by0, &bx1, &by1)) {
        grow_box(bx0, by0, &x0, &y0, &x1, &y1);
        grow_box(bx1, by1, &x0, &y0, &x1, &y1);
    }
    for (int i = 0; i < writing.ink.strokes.count; i++) {
        const Item* item = &writing.ink.strokes.items[i];
        grow_box(item->left, item->top, &x0, &y0, &x1, &y1);
        grow_box(item->right, item->bottom, &x0, &y0, &x1, &y1);
    }
    float w = x1 - x0 + 20, h = y1 - y0 + 20;
    float scale = fminf(TOP_WIDTH / w, SCREEN_HEIGHT / h);
    float left = (TOP_WIDTH - w * scale) / 2 + 10 * scale, top = (SCREEN_HEIGHT - h * scale) / 2 + 10 * scale;
    View view = {x0, y0, left, top, scale, 0, 0, TOP_WIDTH, SCREEN_HEIGHT, COLOUR_TEXT, app.text_buffer};
    if (app.has_drawing) draw_items(&app.drawing.items, &view);
    draw_items(&writing.ink.strokes, &view);
    float rx = left + (writing.x - x0) * scale, ry = top + (writing.y - y0) * scale;
    float rw = BOTTOM_WIDTH * scale, rh = SCREEN_HEIGHT * scale;
    C2D_DrawRectSolid(rx, ry, 0, rw, 1, COLOUR_ACCENT);
    C2D_DrawRectSolid(rx, ry + rh - 1, 0, rw, 1, COLOUR_ACCENT);
    C2D_DrawRectSolid(rx, ry, 0, 1, rh, COLOUR_ACCENT);
    C2D_DrawRectSolid(rx + rw - 1, ry, 0, 1, rh, COLOUR_ACCENT);
}

static void draw_write_bottom(void) {
    View view = {writing.x, writing.y, 0, 0, 1.0f, 0, 0, BOTTOM_WIDTH, SCREEN_HEIGHT, COLOUR_TEXT, app.text_buffer};
    if (app.has_drawing) draw_items(&app.drawing.items, &view);
    draw_items(&writing.ink.strokes, &view);
    Item current;
    if (write_current(&writing, &current)) {
        ItemList one = {&current, 1};
        draw_items(&one, &view);
    }
    // The tool, colour and width, and the buttons, in a strip along the bottom.
    C2D_DrawRectSolid(0, SCREEN_HEIGHT - 34, 0, BOTTOM_WIDTH, 34, COLOUR_SIDE);
    unsigned rgb = writing.colour == PEN_INK ? 0x1a1816 : PEN_RGB[writing.colour];
    C2D_DrawRectSolid(5, SCREEN_HEIGHT - 31, 0, 14, 14, COLOUR_LINE);
    C2D_DrawRectSolid(6, SCREEN_HEIGHT - 30, 0, 12, 12, C2D_Color32((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff, 0xff));
    static const char* const names[TOOL_COUNT] = {S_TOOL_PEN, S_TOOL_HIGHLIGHTER, S_TOOL_ERASER};
    char line[64];
    snprintf(line, sizeof line, "%s  %d", names[writing.tool], (int)write_width(&writing));
    draw_text(line, 26, SCREEN_HEIGHT - 32, 0.45f, COLOUR_TEXT, 0);
    draw_text(writing.failed ? S_WRITE_FAILED : S_WRITE_KEYS, 5, SCREEN_HEIGHT - 16, 0.36f, writing.failed ? COLOUR_ACCENT : COLOUR_SOFT, 0);
}

// ---- about ----

static void draw_about_top(void) {
    draw_text(S_ABOUT_TITLE, TOP_WIDTH / 2, 30, 0.8f, COLOUR_ACCENT, C2D_AlignCenter);
    char line[64];
    snprintf(line, sizeof line, S_VERSION, SCALENOTE_VERSION);
    draw_text(line, TOP_WIDTH / 2, 70, 0.5f, COLOUR_SOFT, C2D_AlignCenter);
    draw_wrapped(S_LICENCE, MARGIN * 2, 110, 0.5f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
    draw_wrapped(S_ORIGIN, MARGIN * 2, 160, 0.5f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
}

static void draw_about_bottom(void) {
    draw_wrapped(S_CONTROLS, MARGIN, MARGIN, 0.42f, COLOUR_TEXT, BOTTOM_WIDTH - 2 * MARGIN);
    draw_text(S_ABOUT_HINT, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
}

// ---- settings (0.8.3) ----

#define SETTINGS_COUNT 3
#define SETTINGS_TOP 12.0f
#define SETTINGS_ROW 36.0f
static const char* const SETTINGS_ROWS[SETTINGS_COUNT] = {S_SETTINGS_SYNC, S_SETTINGS_ABOUT, S_SETTINGS_UPDATE};
static int settings_row;

static void draw_settings_top(void) {
    draw_text(S_SETTINGS_TITLE, TOP_WIDTH / 2, 30.0f, 0.8f, COLOUR_ACCENT, C2D_AlignCenter);
    char line[64];
    snprintf(line, sizeof line, S_VERSION, SCALENOTE_VERSION);
    draw_text(line, TOP_WIDTH / 2, 70.0f, 0.5f, COLOUR_SOFT, C2D_AlignCenter);
    if (updater_state() == CHECK_NEWER) {
        snprintf(line, sizeof line, S_UPDATE_NOTICE, updater_release()->version);
        draw_text(line, TOP_WIDTH / 2, 110.0f, 0.45f, COLOUR_ACCENT, C2D_AlignCenter);
    }
}

static void draw_settings_bottom(void) {
    for (int row = 0; row < SETTINGS_COUNT; row++) {
        float y = SETTINGS_TOP + (float)row * SETTINGS_ROW;
        if (row == settings_row) C2D_DrawRectSolid(0, y, 0, BOTTOM_WIDTH, SETTINGS_ROW, COLOUR_SIDE);
        draw_text(SETTINGS_ROWS[row], MARGIN * 2, y + 9, 0.6f, row == settings_row ? COLOUR_ACCENT : COLOUR_TEXT, 0);
        C2D_DrawRectSolid(MARGIN, y + SETTINGS_ROW - 1, 0, BOTTOM_WIDTH - 2 * MARGIN, 1, COLOUR_LINE);
    }
    draw_text(S_SETTINGS_KEYS, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
}

// ---- input ----

typedef struct {
    u32 pressed, held, released, repeated;
    int pad_x, pad_y;  // the circle pad, with its resting noise taken off
    touchPosition touch;
} Input;

static int dead_zone(int value) {
    if (value > PAD_DEAD) return value - PAD_DEAD;
    if (value < -PAD_DEAD) return value + PAD_DEAD;
    return 0;
}

static void read_input(Input* in) {
    hidScanInput();
    in->pressed = hidKeysDown();
    // Pressed this frame, or held long enough to come round again (for moving through lists).
    in->repeated = hidKeysDownRepeat();
    in->held = hidKeysHeld();
    in->released = hidKeysUp();
    circlePosition pad;
    hidCircleRead(&pad);
    in->pad_x = dead_zone(pad.dx);
    in->pad_y = dead_zone(pad.dy);
    hidTouchRead(&in->touch);
}

// Where B goes from Settings: the list or the page it was opened from.
static Mode back_from_settings = MODE_LIST;
static touchPosition touch_start, touch_last;
static bool touching, dragged;

static Mode list_input(const Input* in) {
    if (in->pressed & KEY_SELECT) {
        back_from_settings = MODE_LIST;
        settings_row = 0;
        return MODE_SETTINGS;
    }
    if ((in->pressed & KEY_B) && app.folder[0]) list_up();
    if (app.count == 0) return MODE_LIST;
    if ((in->repeated & KEY_DOWN) && app.selected + 1 < app.count) app.selected++;
    if ((in->repeated & KEY_UP) && app.selected > 0) app.selected--;
    if (in->repeated & (KEY_R | KEY_DRIGHT)) app.selected = app.selected + LIST_ROWS < app.count ? app.selected + LIST_ROWS : app.count - 1;
    if (in->repeated & (KEY_L | KEY_DLEFT)) app.selected = app.selected > LIST_ROWS ? app.selected - LIST_ROWS : 0;
    bool open = in->pressed & KEY_A;
    if (in->pressed & KEY_TOUCH) {
        float y = in->touch.py - LIST_TOP;
        size_t row = app.first_row + (size_t)(y / LIST_ROW);
        if (y >= 0 && row < app.count && row < app.first_row + LIST_ROWS) {
            app.selected = row;
            open = true;
        }
    }
    keep_selected_visible();
    if (!open) return MODE_LIST;
    const Entry* entry = &app.entries[app.selected];
    if (entry->kind == ENTRY_FOLDER) {
        char inside[VAULT_MAX_PATH];
        if (text_join(inside, sizeof inside, app.folder, entry->name)) list_load(inside);
        return MODE_LIST;
    }
    page_open(app.folder, entry->name);
    return MODE_PAGE;
}

static Mode page_input(const Input* in) {
    if (in->pressed & KEY_B) {
        page_close();
        return MODE_LIST;
    }
    if (in->pressed & KEY_SELECT) {
        back_from_settings = MODE_PAGE;
        settings_row = 0;
        return MODE_SETTINGS;
    }
    if (in->pressed & KEY_ZL) neighbour_page(-1);
    if (in->pressed & KEY_ZR) neighbour_page(1);
    if (app.failed) return MODE_PAGE;
    // Text size, keeping the place.
    int size = app.size_index;
    if ((in->pressed & KEY_R) && size + 1 < SIZE_COUNT) size++;
    if ((in->pressed & KEY_L) && size > 0) size--;
    if (size != app.size_index) {
        app.size_index = size;
        relayout();
    }
    // Scrolling: the circle pad (faster the further it is pushed), the D-pad, the C-stick, or a
    // drag on the bottom screen.
    float speed = (float)in->pad_y / 10.0f;
    if (in->held & KEY_DUP) speed += 6.0f;
    if (in->held & KEY_DDOWN) speed -= 6.0f;
    if (in->held & KEY_CSTICK_UP) speed += 14.0f;
    if (in->held & KEY_CSTICK_DOWN) speed -= 14.0f;
    app.scroll -= speed;
    if (in->pressed & KEY_TOUCH) {
        touch_start = touch_last = in->touch;
        touching = true;
        dragged = false;
    } else if ((in->held & KEY_TOUCH) && touching) {
        app.scroll -= (float)in->touch.py - (float)touch_last.py;
        if (abs(in->touch.py - touch_start.py) > TAP_SLACK || abs(in->touch.px - touch_start.px) > TAP_SLACK) dragged = true;
        touch_last = in->touch;
    } else if ((in->released & KEY_TOUCH) && touching) {
        touching = false;
        // A tap on a picture, drawing or animation opens it on its own.
        if (!dragged && on_write_button(touch_last) && write_start()) return MODE_WRITE;
        if (!dragged && app.has_drawing && on_switch(touch_last)) {
            view_open(-1);
            return MODE_VIEW;
        }
        if (!dragged) {
            int block = media_at(app.scroll + SCREEN_HEIGHT + touch_last.py);
            if (block >= 0) {
                view_open(block);
                return MODE_VIEW;
            }
        }
    }
    float max = page_max_scroll();
    if (app.scroll > max) app.scroll = max;
    if (app.scroll < 0) app.scroll = 0;
    // Animations in steps: D-pad left and right.
    int animation = animation_on_screen();
    if (animation >= 0 && (in->pressed & (KEY_DLEFT | KEY_DRIGHT))) {
        const Animation* a = canvas_animation(&app.drawing, app.page.blocks[animation].id);
        Media* m = &app.media[animation];
        if (a && (in->pressed & KEY_DRIGHT) && m->step + 1 < a->step_count) m->step++;
        if (a && (in->pressed & KEY_DLEFT) && m->step > 0) m->step--;
        m->step_time = osGetTime();
    }
    if (in->pressed & KEY_A) {
        int block = media_on_screen();
        if (block >= 0) {
            view_open(block);
            return MODE_VIEW;
        }
    }
    if ((in->pressed & KEY_Y) && app.has_drawing) {
        view_open(-1);
        return MODE_VIEW;
    }
    if ((in->pressed & KEY_X) && write_start()) return MODE_WRITE;
    return MODE_PAGE;
}

static Mode view_input(const Input* in) {
    // Y and the switch button go back to the text from the whole drawing, as B does.
    bool switch_back = app.view_block < 0 && ((in->pressed & KEY_Y) || ((in->pressed & KEY_TOUCH) && on_switch(in->touch)));
    bool to_write = app.view_block < 0 && !switch_back && !(in->pressed & KEY_B) && (in->pressed & KEY_X) && write_start();
    if ((in->pressed & KEY_B) || switch_back || to_write) {
        if (app.view_picture.loaded) picture_free(&app.view_picture);
        if (view_ink_loaded) ink_free(&view_ink);
        view_ink_loaded = false;
        return to_write ? MODE_WRITE : MODE_PAGE;
    }
    if (in->pressed & KEY_R) app.view_zoom = fminf(app.view_zoom * 1.5f, 12.0f);
    if (in->pressed & KEY_L) app.view_zoom = fmaxf(app.view_zoom / 1.5f, 1.0f);
    app.view_x += (float)in->pad_x / 8.0f;
    app.view_y -= (float)in->pad_y / 8.0f;
    if (in->held & KEY_DLEFT) app.view_x -= 5;
    if (in->held & KEY_DRIGHT) app.view_x += 5;
    if (in->held & KEY_DUP) app.view_y -= 5;
    if (in->held & KEY_DDOWN) app.view_y += 5;
    if (in->pressed & KEY_TOUCH) {
        touch_last = in->touch;
    } else if (in->held & KEY_TOUCH) {
        app.view_x -= (float)in->touch.px - (float)touch_last.px;
        app.view_y -= (float)in->touch.py - (float)touch_last.py;
        touch_last = in->touch;
    }
    if (app.view_zoom <= 1.0f) app.view_x = app.view_y = 0;
    return MODE_VIEW;
}


static Mode write_input(const Input* in) {
    if (in->pressed & KEY_B) {
        write_touch_up(&writing);
        write_close(&writing);
        return MODE_PAGE;
    }
    if (in->pressed & KEY_A) write_next_tool(&writing);
    if (in->pressed & KEY_R) write_step_colour(&writing, 1);
    if (in->pressed & KEY_L) write_step_colour(&writing, -1);
    if (in->pressed & KEY_DUP) write_step_width(&writing, 1);
    if (in->pressed & KEY_DDOWN) write_step_width(&writing, -1);
    if (in->pressed & KEY_Y) write_undo(&writing);
    // Moving over the sheet: the circle pad, or the C-stick for a bigger step.
    write_pan(&writing, (float)in->pad_x / 8.0f, -(float)in->pad_y / 8.0f);
    if (in->held & KEY_CSTICK_LEFT) write_pan(&writing, -12, 0);
    if (in->held & KEY_CSTICK_RIGHT) write_pan(&writing, 12, 0);
    if (in->held & KEY_CSTICK_UP) write_pan(&writing, 0, -12);
    if (in->held & KEY_CSTICK_DOWN) write_pan(&writing, 0, 12);
    if (in->pressed & KEY_TOUCH) write_touch_down(&writing, (float)in->touch.px, (float)in->touch.py);
    else if (in->held & KEY_TOUCH) write_touch_move(&writing, (float)in->touch.px, (float)in->touch.py);
    if (in->released & KEY_TOUCH) write_touch_up(&writing);
    return MODE_WRITE;
}

// ---- sync ----

#define CAMERA_WIDTH 400
#define CAMERA_HEIGHT 240
#define SOC_SIZE 0x100000

// The network is started the first time it is needed, and stopped when the app ends.
static u32* soc_buffer;

static bool network_start(void) {
    if (soc_buffer) return true;
    soc_buffer = memalign(0x1000, SOC_SIZE);
    if (soc_buffer && R_SUCCEEDED(socInit(soc_buffer, SOC_SIZE))) return true;
    free(soc_buffer);
    soc_buffer = NULL;
    return false;
}

static void network_stop(void) {
    if (!soc_buffer) return;
    socExit();
    free(soc_buffer);
    soc_buffer = NULL;
}

static const char* sync_problem(SyncResult result) {
    switch (result) {
        case SYNC_OK: return "";
        case SYNC_NOT_PAIRED: return S_SYNC_NOT_PAIRED_ERROR;
        case SYNC_BAD_CODE: return S_SYNC_BAD_CODE;
        case SYNC_NO_CONNECTION: return S_SYNC_NO_CONNECTION;
        case SYNC_REFUSED: return S_SYNC_REFUSED;
        case SYNC_WRONG_DEVICE: return S_SYNC_WRONG_DEVICE;
        case SYNC_BUSY: return S_SYNC_BUSY;
        case SYNC_DAMAGED: return S_SYNC_DAMAGED;
        case SYNC_NO_SPACE: return S_SYNC_NO_SPACE;
        case SYNC_NO_RANDOM: return S_SYNC_NO_RANDOM;
    }
    return S_SYNC_DAMAGED;
}

// One frame with a line of what is happening, drawn while the sync waits for the network (it
// runs between frames, so the screens would otherwise stay still).
static void show_busy(const char* title, const char* line) {
    C2D_TextBufClear(app.text_buffer);
    C3D_FrameBegin(C3D_FRAME_SYNCDRAW);
    C2D_TargetClear(app.top, COLOUR_BG);
    C2D_SceneBegin(app.top);
    draw_text(title, TOP_WIDTH / 2, 40.0f, 0.8f, COLOUR_ACCENT, C2D_AlignCenter);
    draw_wrapped(line, MARGIN * 2, 100.0f, 0.55f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
    C2D_TargetClear(app.bottom, COLOUR_BG);
    C2D_SceneBegin(app.bottom);
    C3D_FrameEnd(0);
}

static void show_progress(void* user, const SyncProgress* progress, const char* path) {
    (void)user;
    (void)path;
    // Every few files, and the last one: drawing a frame per file would slow a big sync down.
    if (progress->done % 8 != 0 && progress->done != progress->total) return;
    char line[64];
    snprintf(line, sizeof line, S_SYNCING, progress->done, progress->total);
    show_busy(S_SYNC_TITLE, line);
}

static void sync_now(void) {
    char line[120];
    snprintf(line, sizeof line, S_SYNC_CONNECTING, app.pairing.name[0] ? app.pairing.name : app.pairing.address);
    show_busy(S_SYNC_TITLE, line);
    SyncProgress progress;
    SyncResult result = network_start() ? sync_run(&app.pairing, VAULT_ROOT, show_progress, NULL, &progress) : SYNC_NO_CONNECTION;
    if (result != SYNC_OK) {
        snprintf(app.sync_message, sizeof app.sync_message, "%s", sync_problem(result));
    } else if (progress.fetched + progress.removed == 0) {
        snprintf(app.sync_message, sizeof app.sync_message, "%s", S_SYNC_SAME);
    } else {
        snprintf(app.sync_message, sizeof app.sync_message, S_SYNC_DONE, progress.fetched, progress.removed);
    }
    if (result == SYNC_OK) {
        size_t used = strlen(app.sync_message);
        if (progress.ink_sent > 0 && used < sizeof app.sync_message) snprintf(app.sync_message + used, sizeof app.sync_message - used, S_SYNC_INK_SENT, progress.ink_sent);
        used = strlen(app.sync_message);
        if (progress.ink_kept > 0 && used < sizeof app.sync_message) snprintf(app.sync_message + used, sizeof app.sync_message - used, S_SYNC_INK_KEPT, progress.ink_kept);
    }
    // The open page may have a newer text and drawing now (and now holds the strokes that were just
    // sent): read it again, in the same place.
    if (result == SYNC_OK && app.page_open && page_name[0]) {
        char folder[VAULT_MAX_PATH], name[VAULT_MAX_NAME];
        text_copy(folder, sizeof folder, app.page_folder);
        text_copy(name, sizeof name, page_name);
        float scroll = app.scroll;
        page_open(folder, name);
        app.scroll = scroll;
    }
    // Folders, pages and folder colours may have changed: read them again. The folder that was
    // open stays open; one that is gone (or now empty) gives way to the top.
    looks_free(app.looks);
    app.looks = looks_load(VAULT_ROOT);
    list_load(app.folder);
    if (app.count == 0 && app.folder[0]) list_load("");
}

static void draw_sync_top(void) {
    draw_text(S_SYNC_TITLE, TOP_WIDTH / 2, 30.0f, 0.8f, COLOUR_ACCENT, C2D_AlignCenter);
    char line[120];
    if (app.paired) {
        snprintf(line, sizeof line, S_SYNC_PAIRED, app.pairing.name[0] ? app.pairing.name : app.pairing.address);
        draw_wrapped(line, MARGIN * 2, 76.0f, 0.6f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
        draw_wrapped(S_SYNC_CHOOSE, MARGIN * 2, 110.0f, 0.5f, COLOUR_SOFT, TOP_WIDTH - 4 * MARGIN);
    } else {
        draw_wrapped(S_SYNC_NOT_PAIRED, MARGIN * 2, 76.0f, 0.6f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
        draw_wrapped(S_SYNC_HOW, MARGIN * 2, 110.0f, 0.5f, COLOUR_SOFT, TOP_WIDTH - 4 * MARGIN);
    }
    if (app.sync_message[0]) draw_wrapped(app.sync_message, MARGIN * 2, 172.0f, 0.5f, COLOUR_ACCENT, TOP_WIDTH - 4 * MARGIN);
}

static void draw_sync_bottom(void) {
    draw_wrapped(app.paired ? S_SYNC_KEYS : S_SYNC_KEYS_UNPAIRED, MARGIN, MARGIN, 0.5f, COLOUR_TEXT, BOTTOM_WIDTH - 2 * MARGIN);
}

// ---- pairing: the camera ----

typedef struct {
    bool on;
    u32 transfer;
    u16* frame;
    QrScanner* scanner;
    Picture picture;
    Handle receive;      // set while a picture is on its way
    Handle interrupted;  // signalled when the camera's buffer overflowed and capture stopped
    bool restart;
    u64 started;         // when the camera was turned on, in milliseconds
    unsigned pictures;   // how many have arrived
} Camera;

// How long one frame waits for a picture, so that the buttons stay lively.
#define CAMERA_WAIT 100000000LL  // nanoseconds
#define CAMERA_SILENT 4000       // milliseconds without a first picture before saying so

static Camera camera;

static void camera_stop(void) {
    if (camera.on) {
        CAMU_StopCapture(PORT_CAM1);
        if (camera.receive) svcCloseHandle(camera.receive);
        if (camera.interrupted) svcCloseHandle(camera.interrupted);
        camera.receive = camera.interrupted = 0;
        CAMU_Activate(SELECT_NONE);
        camExit();
    }
    camera.on = false;
    picture_free(&camera.picture);
    qrscan_free(camera.scanner);
    camera.scanner = NULL;
    free(camera.frame);
    camera.frame = NULL;
}

// The outer camera at the top screen's size, in RGB565, as libctru's camera service gives it.
// The order of the calls, and the handling in camera_take, follow devkitPro's camera/video
// example.
static bool camera_start(void) {
    memset(&camera, 0, sizeof camera);
    camera.frame = malloc(CAMERA_WIDTH * CAMERA_HEIGHT * sizeof *camera.frame);
    camera.scanner = qrscan_new(CAMERA_WIDTH, CAMERA_HEIGHT);
    if (!camera.frame || !camera.scanner || R_FAILED(camInit())) {
        camera_stop();
        return false;
    }
    camera.on = true;
    bool ok = R_SUCCEEDED(CAMU_SetSize(SELECT_OUT1, SIZE_CTR_TOP_LCD, CONTEXT_A)) &&
              R_SUCCEEDED(CAMU_SetOutputFormat(SELECT_OUT1, OUTPUT_RGB_565, CONTEXT_A)) &&
              R_SUCCEEDED(CAMU_SetFrameRate(SELECT_OUT1, FRAME_RATE_30)) &&
              R_SUCCEEDED(CAMU_SetNoiseFilter(SELECT_OUT1, true)) &&
              R_SUCCEEDED(CAMU_SetAutoExposure(SELECT_OUT1, true)) &&
              R_SUCCEEDED(CAMU_SetAutoWhiteBalance(SELECT_OUT1, true)) &&
              R_SUCCEEDED(CAMU_SetTrimming(PORT_CAM1, false)) &&
              R_SUCCEEDED(CAMU_GetMaxBytes(&camera.transfer, CAMERA_WIDTH, CAMERA_HEIGHT)) &&
              R_SUCCEEDED(CAMU_SetTransferBytes(PORT_CAM1, camera.transfer, CAMERA_WIDTH, CAMERA_HEIGHT)) &&
              R_SUCCEEDED(CAMU_Activate(SELECT_OUT1)) &&
              R_SUCCEEDED(CAMU_GetBufferErrorInterruptEvent(&camera.interrupted, PORT_CAM1)) &&
              R_SUCCEEDED(CAMU_ClearBuffer(PORT_CAM1)) && R_SUCCEEDED(CAMU_StartCapture(PORT_CAM1));
    camera.started = osGetTime();
    if (!ok) camera_stop();
    return ok;
}

// Whether a new picture arrived in camera.frame. A picture that is not there yet stays on its
// way and is looked for again next frame: asking for a second one meanwhile hangs the console.
static bool camera_take(void) {
    if (!camera.receive &&
        R_FAILED(CAMU_SetReceiving(&camera.receive, camera.frame, PORT_CAM1, CAMERA_WIDTH * CAMERA_HEIGHT * 2, (s16)camera.transfer))) {
        camera.receive = 0;
        return false;
    }
    if (camera.restart) {
        CAMU_StartCapture(PORT_CAM1);
        camera.restart = false;
    }
    Handle events[2] = {camera.interrupted, camera.receive};
    s32 index = -1;
    Result result = svcWaitSynchronizationN(&index, events, 2, false, CAMERA_WAIT);
    // Running out of time is not a failure code on the 3DS, so it must be asked for by name.
    if (R_FAILED(result) || R_DESCRIPTION(result) == RD_TIMEOUT) return false;
    svcCloseHandle(camera.receive);
    camera.receive = 0;
    if (index == 0) {  // the buffer overflowed: start capturing again
        camera.restart = true;
        return false;
    }
    camera.pictures++;
    return true;
}

static Mode scan_open(void) {
    app.sync_message[0] = '\0';
    if (!camera_start()) {
        snprintf(app.sync_message, sizeof app.sync_message, "%s", S_SCAN_NO_CAMERA);
        return MODE_SYNC;
    }
    return MODE_SCAN;
}

static Mode scan_input(const Input* in) {
    if (in->pressed & KEY_B) {
        camera_stop();
        return MODE_SYNC;
    }
    if (!camera_take()) return MODE_SCAN;
    Pixels pixels = {.pixels = camera.frame, .width = CAMERA_WIDTH, .height = CAMERA_HEIGHT};
    picture_update(&pixels, &camera.picture);
    // Reading a code takes a while on the 3DS: every third picture, so the preview stays smooth.
    if (camera.pictures % 3 != 0) return MODE_SCAN;
    char text[256];
    size_t length;
    qrscan_from_rgb565(camera.scanner, camera.frame);
    if (!qrscan_find(camera.scanner, text, sizeof text, &length)) return MODE_SCAN;
    camera_stop();
    show_busy(S_SYNC_TITLE, S_PAIRING);
    Pairing found;
    SyncResult result = network_start() ? sync_pair(text, length, &found) : SYNC_NO_CONNECTION;
    crypto_wipe(text, sizeof text);  // the code held the one-time secret
    if (result == SYNC_OK) {
        app.pairing = found;
        app.paired = true;
        snprintf(app.sync_message, sizeof app.sync_message, S_PAIRED, found.name[0] ? found.name : found.address);
    } else {
        snprintf(app.sync_message, sizeof app.sync_message, "%s", sync_problem(result));
    }
    return MODE_SYNC;
}

static void draw_scan_top(void) {
    if (camera.picture.loaded) C2D_DrawImageAt(camera.picture.image, 0, 0, 0.0f, NULL, 1.0f, 1.0f);
}

static void draw_scan_bottom(void) {
    draw_text(S_SCAN_TITLE, MARGIN, MARGIN, 0.6f, COLOUR_ACCENT, 0);
    bool silent = !camera.pictures && osGetTime() - camera.started > CAMERA_SILENT;
    draw_wrapped(silent ? S_SCAN_NO_PICTURE : S_SCAN_HINT, MARGIN, 40.0f, 0.5f, COLOUR_TEXT, BOTTOM_WIDTH - 2 * MARGIN);
    draw_text(S_SCAN_KEYS, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
}

static Mode sync_input(const Input* in) {
    if (in->pressed & KEY_B) return MODE_SETTINGS;
    if (in->pressed & KEY_X) return scan_open();
    if ((in->pressed & KEY_A) && app.paired) sync_now();
    return MODE_SYNC;
}

// ---- update (0.8.1) ----

static const char* update_message;  // what happened, after pressing Update
static bool update_done;
static int update_line;             // the first line of "what changed" shown

static Mode update_open(void) {
    update_message = NULL;
    update_line = 0;
    if (update_done) return MODE_UPDATE;
    if (network_start()) updater_check();
    else update_message = S_UPDATE_NO_CONNECTION;
    return MODE_UPDATE;
}

static void draw_update_top(void) {
    draw_text(S_UPDATE_TITLE, TOP_WIDTH / 2, 12.0f, 0.7f, COLOUR_ACCENT, C2D_AlignCenter);
    char line[80];
    snprintf(line, sizeof line, S_UPDATE_YOURS, SCALENOTE_VERSION);
    draw_text(line, MARGIN * 2, 42.0f, 0.5f, COLOUR_TEXT, 0);
    CheckState state = updater_state();
    if (state == CHECK_NEWER) {
        snprintf(line, sizeof line, S_UPDATE_NEWEST, updater_release()->version);
        draw_text(line, MARGIN * 2, 58.0f, 0.5f, COLOUR_TEXT, 0);
    }
    const char* message = update_message;
    if (!message && state == CHECK_RUNNING) message = S_UPDATE_CHECKING;
    if (!message && state == CHECK_CURRENT) message = S_UPDATE_CURRENT;
    if (!message && state == CHECK_FAILED) message = S_UPDATE_NO_CONNECTION;
    if (message) {
        draw_wrapped(message, MARGIN * 2, 90.0f, 0.55f, COLOUR_TEXT, TOP_WIDTH - 4 * MARGIN);
        return;
    }
    if (state != CHECK_NEWER) return;
    // What changed, from the chosen line on; up and down move through it.
    const char* notes = updater_release()->notes;
    for (int i = 0; i < update_line; i++) {
        const char* next = strchr(notes, '\n');
        if (!next) break;
        notes = next + 1;
    }
    draw_wrapped(notes, MARGIN * 2, 84.0f, 0.45f, COLOUR_SOFT, TOP_WIDTH - 4 * MARGIN);
}

static void draw_update_bottom(void) {
    const char* keys = update_done ? S_UPDATE_KEYS_DONE : updater_state() == CHECK_NEWER && updater_possible() ? S_UPDATE_KEYS_NEWER : S_UPDATE_KEYS;
    draw_wrapped(keys, MARGIN, MARGIN, 0.5f, COLOUR_TEXT, BOTTOM_WIDTH - 2 * MARGIN);
    if (updater_state() == CHECK_NEWER && !updater_possible()) {
        draw_wrapped(S_UPDATE_NOT_FROM_HERE, MARGIN, 110.0f, 0.5f, COLOUR_SOFT, BOTTOM_WIDTH - 2 * MARGIN);
    }
    draw_text(updater_auto() ? S_UPDATE_AUTO_ON : S_UPDATE_AUTO_OFF, MARGIN, 218.0f, 0.42f, COLOUR_SOFT, 0);
}

// Redraws the progress every 32 KB or so, and lets B stop the download.
static bool update_progress(void* user, size_t done) {
    size_t* shown = user;
    hidScanInput();
    if (hidKeysDown() & KEY_B) return true;
    if (done / (32 * 1024) != *shown) {
        *shown = done / (32 * 1024);
        char line[64];
        snprintf(line, sizeof line, S_UPDATE_DOWNLOADING, (unsigned)(done / 1024));
        show_busy(S_UPDATE_TITLE, line);
    }
    return false;
}

static void update_now(void) {
    // Neither the HOME menu nor sleep may cut an installation in half.
    aptSetHomeAllowed(false);
    aptSetSleepAllowed(false);
    size_t shown = (size_t)-1;
    show_busy(S_UPDATE_TITLE, S_UPDATE_CHECKING);
    InstallResult result = updater_install(update_progress, &shown);
    aptSetHomeAllowed(true);
    aptSetSleepAllowed(true);
    update_done = result == INSTALL_OK;
    update_message = result == INSTALL_OK          ? S_UPDATE_DONE
                     : result == INSTALL_SIGNATURE ? S_UPDATE_BAD_SIGNATURE
                     : result == INSTALL_WRITE     ? S_UPDATE_NOT_WRITTEN
                                                   : S_UPDATE_STOPPED;
}

static Mode update_input(const Input* in) {
    if (in->pressed & KEY_B) return MODE_SETTINGS;
    if (in->pressed & KEY_X) updater_set_auto(!updater_auto());
    if (in->pressed & KEY_DDOWN) {
        const char* notes = updater_release()->notes;
        int lines = 0;
        if (updater_state() == CHECK_NEWER) {
            for (const char* p = notes; *p; p++) lines += *p == '\n';
        }
        if (update_line + 1 < lines) update_line++;
    }
    if ((in->pressed & KEY_DUP) && update_line > 0) update_line--;
    if ((in->pressed & KEY_A) && !update_done && updater_state() == CHECK_NEWER && updater_possible()) update_now();
    return MODE_UPDATE;
}

static Mode settings_input(const Input* in) {
    if (in->pressed & (KEY_B | KEY_SELECT)) return back_from_settings;
    if ((in->repeated & KEY_DOWN) && settings_row + 1 < SETTINGS_COUNT) settings_row++;
    if ((in->repeated & KEY_UP) && settings_row > 0) settings_row--;
    bool open = in->pressed & KEY_A;
    if (in->pressed & KEY_TOUCH) {
        float y = in->touch.py - SETTINGS_TOP;
        if (y >= 0 && y < SETTINGS_COUNT * SETTINGS_ROW) {
            settings_row = (int)(y / SETTINGS_ROW);
            open = true;
        }
    }
    if (!open) return MODE_SETTINGS;
    if (settings_row == 0) {
        app.sync_message[0] = '\0';
        return MODE_SYNC;
    }
    if (settings_row == 1) return MODE_ABOUT;
    return update_open();
}

// ---- start ----

int main(int argc, char** argv) {
    gfxInitDefault();
    C3D_Init(C3D_DEFAULT_CMDBUF_SIZE);
    C2D_Init(MAX_OBJECTS);
    C2D_Prepare();
    C3D_RenderTarget* top = C2D_CreateScreenTarget(GFX_TOP, GFX_LEFT);
    C3D_RenderTarget* bottom = C2D_CreateScreenTarget(GFX_BOTTOM, GFX_LEFT);
    app.top = top;
    app.bottom = bottom;
    // Random numbers for keys (sync.c); the network itself starts when it is first needed.
    psInit();
    app.paired = sync_load_pairing(&app.pairing);
    // A held button moves again after a third of a second, then 15 times a second (in frames).
    hidSetRepeatParameters(20, 4);
    app.text_buffer = C2D_TextBufNew(16384);
    app.measure_buffer = C2D_TextBufNew(1024);
    app.entries = calloc(VAULT_MAX_ENTRIES, sizeof *app.entries);
    app.size_index = SIZE_NORMAL;
    app.looks = looks_load(VAULT_ROOT);
    if (app.entries) list_load("");
    Mode mode = MODE_LIST;
    updater_start(argc > 0 ? argv[0] : NULL);
    // Check for a newer version, only when Wi-Fi is already connected. Installing is always asked.
    if (updater_auto() && R_SUCCEEDED(acInit())) {
        u32 wifi = 0;
        if (R_SUCCEEDED(ACU_GetWifiStatus(&wifi)) && wifi != 0 && network_start()) updater_check();
        acExit();
    }

    while (aptMainLoop() && app.entries) {
        Input in;
        read_input(&in);
        if ((in.pressed & KEY_START) && mode == MODE_LIST) break;
        app.frame++;
        loaded_this_frame = false;
        switch (mode) {
            case MODE_LIST: mode = list_input(&in); break;
            case MODE_PAGE: mode = page_input(&in); break;
            case MODE_VIEW: mode = view_input(&in); break;
            case MODE_WRITE: mode = write_input(&in); break;
            case MODE_SETTINGS: mode = settings_input(&in); break;
            case MODE_ABOUT:
                if (in.pressed & (KEY_B | KEY_SELECT)) mode = MODE_SETTINGS;
                break;
            case MODE_UPDATE: mode = update_input(&in); break;
            case MODE_SYNC: mode = sync_input(&in); break;
            case MODE_SCAN: mode = scan_input(&in); break;
        }

        C2D_TextBufClear(app.text_buffer);
        draw_budget_reset(DRAW_BUDGET);
        C3D_FrameBegin(C3D_FRAME_SYNCDRAW);
        C2D_TargetClear(top, COLOUR_BG);
        C2D_SceneBegin(top);
        switch (mode) {
            case MODE_LIST: draw_list_top(); break;
            case MODE_PAGE: draw_page_part(TOP_LEFT, app.scroll, true); break;
            case MODE_VIEW: draw_view_top(); break;
            case MODE_WRITE: draw_write_top(); break;
            case MODE_SETTINGS: draw_settings_top(); break;
            case MODE_ABOUT: draw_about_top(); break;
            case MODE_SYNC: draw_sync_top(); break;
            case MODE_SCAN: draw_scan_top(); break;
            case MODE_UPDATE: draw_update_top(); break;
        }
        C2D_TargetClear(bottom, COLOUR_BG);
        C2D_SceneBegin(bottom);
        switch (mode) {
            case MODE_LIST: draw_list_bottom(); break;
            case MODE_PAGE:
                draw_page_part(MARGIN, app.scroll + SCREEN_HEIGHT, false);
                if (app.has_drawing && !app.failed) draw_switch(S_TO_DRAWING);
                if (canvas_path[0] && !app.failed) draw_write_button();
                break;
            case MODE_VIEW: draw_view_bottom(); break;
            case MODE_WRITE: draw_write_bottom(); break;
            case MODE_SETTINGS: draw_settings_bottom(); break;
            case MODE_ABOUT: draw_about_bottom(); break;
            case MODE_SYNC: draw_sync_bottom(); break;
            case MODE_SCAN: draw_scan_bottom(); break;
            case MODE_UPDATE: draw_update_bottom(); break;
        }
        C3D_FrameEnd(0);
    }

    camera_stop();
    updater_stop();
    network_stop();
    psExit();
    page_close();
    looks_free(app.looks);
    free(app.entries);
    C2D_TextBufDelete(app.measure_buffer);
    C2D_TextBufDelete(app.text_buffer);
    C2D_Fini();
    C3D_Fini();
    gfxExit();
    return 0;
}
