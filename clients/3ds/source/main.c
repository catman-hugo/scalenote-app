// The ScaleNote app for the 3DS (0.7.7). It lists the pages kept on the SD card on the bottom
// screen and shows the one you open on the top screen: its text, already cut into lines by the
// laptop, and its slides. Syncing comes in a later slice (docs/v0.8.0-3ds-plan.md).
//
// Drawing is done with citro2d, devkitPro's small 2D library for the 3DS, using the system's own
// font, so the app needs no font files of its own.

#include <3ds.h>
#include <citro2d.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "image.h"
#include "page.h"
#include "texts.h"
#include "version.h"

// The colours of ScaleNote's light theme (web/style.css), so the 3DS looks like the other apps.
#define COLOUR_BG C2D_Color32(0xf9, 0xf7, 0xf4, 0xff)
#define COLOUR_SIDE C2D_Color32(0xe8, 0xe5, 0xe1, 0xff)
#define COLOUR_TEXT C2D_Color32(0x1a, 0x18, 0x16, 0xff)
#define COLOUR_SOFT C2D_Color32(0x5c, 0x58, 0x54, 0xff)
#define COLOUR_ACCENT C2D_Color32(0x80, 0x5c, 0x29, 0xff)
#define COLOUR_LINE C2D_Color32(0xcc, 0xcb, 0xc8, 0xff)

#define TOP_WIDTH 400.0f
#define BOTTOM_WIDTH 320.0f
#define SCREEN_HEIGHT 240.0f
#define MARGIN 10.0f
#define LIST_ROW 24.0f
#define LIST_TOP 28.0f
#define LIST_ROWS 7
#define MAX_PICTURES 40

// Heights of the kinds of line, in pixels, and the text sizes that go with them.
#define TEXT_SCALE 0.5f
#define HEADING_SCALE 0.65f
#define TEXT_HEIGHT 16.0f
#define HEADING_HEIGHT 24.0f
#define EMPTY_HEIGHT 8.0f

static const float ZOOMS[] = {1.0f, 1.5f, 2.0f};
#define ZOOM_COUNT (sizeof ZOOMS / sizeof ZOOMS[0])

typedef struct {
    Page page;
    float* tops;        // where each line starts, from the top of the page
    int* picture_of;    // for an image line, its picture (or -1)
    Picture pictures[MAX_PICTURES];
    int picture_count;
    float height;       // the whole page
    float scroll;       // how far down the page the top of the screen is
    float pan;          // how far right, for zoomed slides
    unsigned zoom;      // an index into ZOOMS
} Reader;

// Draws one line of text. The buffer is cleared every frame, so only what is on screen is parsed.
static void draw_text(C2D_TextBuf buffer, const char* words, float x, float y, float scale, u32 colour, u32 flags) {
    C2D_Text text;
    C2D_TextParse(&text, buffer, words);
    C2D_TextOptimize(&text);
    C2D_DrawText(&text, C2D_WithColor | flags, x, y, 0.0f, scale, scale, colour);
}

static float picture_height(const Reader* reader, int index) {
    if (index < 0) return TEXT_HEIGHT;
    const Picture* picture = &reader->pictures[index];
    float width = TOP_WIDTH - 2 * MARGIN;
    return picture->height * (width / picture->width) * ZOOMS[reader->zoom];
}

// Works out where every line goes (again after a zoom).
static void lay_out(Reader* reader) {
    float y = MARGIN;
    for (size_t i = 0; i < reader->page.count; i++) {
        reader->tops[i] = y;
        switch (reader->page.lines[i].kind) {
            case LINE_HEADING: y += HEADING_HEIGHT; break;
            case LINE_EMPTY: y += EMPTY_HEIGHT; break;
            case LINE_IMAGE: y += picture_height(reader, reader->picture_of[i]) + 6.0f; break;
            default: y += TEXT_HEIGHT; break;
        }
    }
    reader->height = y + MARGIN;
}

static void reader_close(Reader* reader) {
    for (int i = 0; i < reader->picture_count; i++) picture_free(&reader->pictures[i]);
    reader->picture_count = 0;
    free(reader->tops);
    free(reader->picture_of);
    reader->tops = NULL;
    reader->picture_of = NULL;
    page_free(&reader->page);
}

static bool reader_open(Reader* reader, const char* folder) {
    memset(reader, 0, sizeof *reader);
    if (!page_read(folder, &reader->page)) return false;
    size_t count = reader->page.count ? reader->page.count : 1;
    reader->tops = calloc(count, sizeof *reader->tops);
    reader->picture_of = calloc(count, sizeof *reader->picture_of);
    if (!reader->tops || !reader->picture_of) {
        reader_close(reader);
        return false;
    }
    for (size_t i = 0; i < reader->page.count; i++) {
        reader->picture_of[i] = -1;
        PageLine* line = &reader->page.lines[i];
        if (line->kind != LINE_IMAGE || reader->picture_count >= MAX_PICTURES) continue;
        char path[300];
        snprintf(path, sizeof path, "%s/%s/%s", PAGES_ROOT, folder, line->text);
        if (picture_load(path, &reader->pictures[reader->picture_count])) reader->picture_of[i] = reader->picture_count++;
    }
    lay_out(reader);
    return true;
}

static float clamp(float value, float low, float high) {
    if (value < low) return low;
    if (value > high) return high;
    return value;
}

static void draw_page(const Reader* reader, C2D_TextBuf buffer) {
    float width = TOP_WIDTH - 2 * MARGIN;
    for (size_t i = 0; i < reader->page.count; i++) {
        float y = reader->tops[i] - reader->scroll;
        const PageLine* line = &reader->page.lines[i];
        float height = (i + 1 < reader->page.count ? reader->tops[i + 1] : reader->height) - reader->tops[i];
        if (y + height < 0 || y > SCREEN_HEIGHT) continue;
        switch (line->kind) {
            case LINE_HEADING:
                draw_text(buffer, line->text, MARGIN, y, HEADING_SCALE, COLOUR_TEXT, 0);
                break;
            case LINE_BULLET:
                C2D_DrawRectSolid(MARGIN + 2, y + 7, 0.0f, 4, 4, COLOUR_TEXT);
                draw_text(buffer, line->text, MARGIN + 12, y, TEXT_SCALE, COLOUR_TEXT, 0);
                break;
            case LINE_TEXT:
                draw_text(buffer, line->text, MARGIN, y, TEXT_SCALE, COLOUR_TEXT, 0);
                break;
            case LINE_IMAGE: {
                int index = reader->picture_of[i];
                if (index < 0) {
                    draw_text(buffer, S_PICTURE_MISSING, MARGIN, y, TEXT_SCALE, COLOUR_SOFT, 0);
                    break;
                }
                const Picture* picture = &reader->pictures[index];
                float scale = width / picture->width * ZOOMS[reader->zoom];
                C2D_DrawImageAt(picture->image, MARGIN - reader->pan, y, 0.0f, NULL, scale, scale);
                break;
            }
            case LINE_EMPTY:
                break;
        }
    }
}

int main(void) {
    gfxInitDefault();
    C3D_Init(C3D_DEFAULT_CMDBUF_SIZE);
    C2D_Init(C2D_DEFAULT_MAX_OBJECTS);
    C2D_Prepare();

    C3D_RenderTarget* top = C2D_CreateScreenTarget(GFX_TOP, GFX_LEFT);
    C3D_RenderTarget* bottom = C2D_CreateScreenTarget(GFX_BOTTOM, GFX_LEFT);
    C2D_TextBuf buffer = C2D_TextBufNew(8192);

    static PageEntry entries[PAGE_MAX_PAGES];
    size_t page_count = page_list(entries, PAGE_MAX_PAGES);
    size_t selected = 0;
    size_t first_row = 0;
    static Reader reader;
    bool reading = false;
    bool unreadable = false;
    char line[160];
    touchPosition last_touch = {0, 0};
    bool touching = false;

    while (aptMainLoop()) {
        hidScanInput();
        u32 pressed = hidKeysDown();
        u32 held = hidKeysHeld();
        circlePosition pad;
        hidCircleRead(&pad);
        touchPosition touch;
        hidTouchRead(&touch);

        if (!reading) {
            if (pressed & KEY_START) break;
            if (page_count > 0) {
                if ((pressed & KEY_DOWN) && selected + 1 < page_count) selected++;
                if ((pressed & KEY_UP) && selected > 0) selected--;
                if (selected < first_row) first_row = selected;
                if (selected >= first_row + LIST_ROWS) first_row = selected - LIST_ROWS + 1;
                bool open = pressed & KEY_A;
                // A tap on a row opens that page.
                if (pressed & KEY_TOUCH) {
                    float y = touch.py - LIST_TOP;
                    if (y >= 0) {
                        size_t row = first_row + (size_t)(y / LIST_ROW);
                        if (row < page_count && row < first_row + LIST_ROWS) {
                            selected = row;
                            open = true;
                        }
                    }
                }
                if (open) {
                    unreadable = !reader_open(&reader, entries[selected].folder);
                    reading = !unreadable;
                }
            }
        } else {
            if (pressed & KEY_B) {
                reader_close(&reader);
                reading = false;
            } else {
                // Scrolling: the circle pad (faster the further it is pushed), the D-pad, or a
                // finger or the stylus dragged on the bottom screen.
                float speed = pad.dy / 12.0f;
                if (held & KEY_DUP) speed += 6.0f;
                if (held & KEY_DDOWN) speed -= 6.0f;
                reader.scroll -= speed;
                if (held & KEY_TOUCH) {
                    if (touching) reader.scroll -= (float)touch.py - last_touch.py;
                    last_touch = touch;
                    touching = true;
                } else touching = false;
                // Zoom for slides, with L and R; the circle pad moves a zoomed slide sideways.
                unsigned zoom = reader.zoom;
                if ((pressed & KEY_R) && zoom + 1 < ZOOM_COUNT) zoom++;
                if ((pressed & KEY_L) && zoom > 0) zoom--;
                if (zoom != reader.zoom) {
                    float middle = (reader.scroll + SCREEN_HEIGHT / 2) / reader.height;
                    reader.zoom = zoom;
                    lay_out(&reader);
                    reader.scroll = middle * reader.height - SCREEN_HEIGHT / 2;
                }
                float wide = (TOP_WIDTH - 2 * MARGIN) * (ZOOMS[reader.zoom] - 1.0f);
                reader.pan = clamp(reader.pan + pad.dx / 12.0f, 0.0f, wide);
                reader.scroll = clamp(reader.scroll, 0.0f, reader.height > SCREEN_HEIGHT ? reader.height - SCREEN_HEIGHT : 0.0f);
            }
        }

        C2D_TextBufClear(buffer);
        C3D_FrameBegin(C3D_FRAME_SYNCDRAW);

        // The top screen: the open page, or the app's name.
        C2D_TargetClear(top, COLOUR_BG);
        C2D_SceneBegin(top);
        if (reading) draw_page(&reader, buffer);
        else {
            draw_text(buffer, S_APP_NAME, TOP_WIDTH / 2, 90.0f, 1.0f, COLOUR_ACCENT, C2D_AlignCenter);
            draw_text(buffer, S_VERSION_LABEL " " SCALENOTE_VERSION, TOP_WIDTH / 2, 130.0f, 0.5f, COLOUR_SOFT, C2D_AlignCenter);
            if (unreadable) draw_text(buffer, S_PAGE_UNREADABLE, TOP_WIDTH / 2, 160.0f, 0.5f, COLOUR_SOFT, C2D_AlignCenter);
            draw_text(buffer, S_LICENCE, TOP_WIDTH / 2, 200.0f, 0.42f, COLOUR_SOFT, C2D_AlignCenter);
            draw_text(buffer, S_ORIGIN, TOP_WIDTH / 2, 216.0f, 0.42f, COLOUR_SOFT, C2D_AlignCenter);
        }

        // The bottom screen: the list of pages, or the open page's title and what the buttons do.
        C2D_TargetClear(bottom, COLOUR_BG);
        C2D_SceneBegin(bottom);
        if (reading) {
            draw_text(buffer, reader.page.title, MARGIN, MARGIN, 0.6f, COLOUR_TEXT, 0);
            snprintf(line, sizeof line, S_ZOOM, (int)(ZOOMS[reader.zoom] * 100));
            draw_text(buffer, line, MARGIN, 40.0f, 0.5f, COLOUR_SOFT, 0);
            // Where in the page you are: a thin bar on the right.
            if (reader.height > SCREEN_HEIGHT) {
                float part = SCREEN_HEIGHT / reader.height;
                float at = reader.scroll / reader.height;
                C2D_DrawRectSolid(BOTTOM_WIDTH - 6, 70 + at * 130, 0.0f, 3, part * 130 > 6 ? part * 130 : 6, COLOUR_ACCENT);
            }
            draw_text(buffer, S_PAGE_HINT, MARGIN, 214.0f, 0.42f, COLOUR_SOFT, 0);
        } else if (page_count == 0) {
            draw_text(buffer, S_NO_PAGES, 16.0f, 24.0f, 0.6f, COLOUR_TEXT, 0);
            C2D_Text hint;
            C2D_TextParse(&hint, buffer, S_NO_PAGES_HINT);
            C2D_TextOptimize(&hint);
            C2D_DrawText(&hint, C2D_WithColor | C2D_WordWrap, 16.0f, 56.0f, 0.0f, 0.5f, 0.5f, COLOUR_SOFT, BOTTOM_WIDTH - 32.0f);
            draw_text(buffer, S_LIST_HINT, 16.0f, 214.0f, 0.5f, COLOUR_SOFT, 0);
        } else {
            if (page_count == 1) snprintf(line, sizeof line, "%s", S_PAGE_COUNT_ONE);
            else snprintf(line, sizeof line, S_PAGE_COUNT, (unsigned)page_count);
            draw_text(buffer, line, MARGIN, 6.0f, 0.5f, COLOUR_SOFT, 0);
            for (size_t row = first_row; row < page_count && row < first_row + LIST_ROWS; row++) {
                float y = LIST_TOP + (row - first_row) * LIST_ROW;
                if (row == selected) C2D_DrawRectSolid(0, y, 0.0f, BOTTOM_WIDTH, LIST_ROW, COLOUR_SIDE);
                draw_text(buffer, entries[row].title, MARGIN, y + 4, 0.55f, row == selected ? COLOUR_ACCENT : COLOUR_TEXT, 0);
                C2D_DrawRectSolid(MARGIN, y + LIST_ROW - 1, 0.0f, BOTTOM_WIDTH - 2 * MARGIN, 1, COLOUR_LINE);
            }
            draw_text(buffer, S_LIST_HINT, MARGIN, 214.0f, 0.5f, COLOUR_SOFT, 0);
        }

        C3D_FrameEnd(0);
    }

    if (reading) reader_close(&reader);
    C2D_TextBufDelete(buffer);
    C2D_Fini();
    C3D_Fini();
    gfxExit();
    return 0;
}
