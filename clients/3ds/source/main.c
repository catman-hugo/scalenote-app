// The ScaleNote app for the 3DS (0.9.0, slice 1): it starts, shows its name and that there are
// no pages yet, and quits with START or B. Reading pages and syncing come in the next slices
// (docs/v0.9.0-plan.md).
//
// Drawing is done with citro2d, devkitPro's small 2D library for the 3DS, using the system's
// own font, so the app needs no font files of its own.

#include <3ds.h>
#include <citro2d.h>

#include "strings.h"
#include "version.h"

// The colours of ScaleNote's light theme (web/style.css), so the 3DS looks like the other apps.
#define COLOUR_BG C2D_Color32(0xf9, 0xf7, 0xf4, 0xff)
#define COLOUR_TEXT C2D_Color32(0x1a, 0x18, 0x16, 0xff)
#define COLOUR_SOFT C2D_Color32(0x5c, 0x58, 0x54, 0xff)
#define COLOUR_ACCENT C2D_Color32(0x80, 0x5c, 0x29, 0xff)

// Screen widths in pixels; both screens are 240 pixels high.
#define TOP_WIDTH 400.0f
#define BOTTOM_WIDTH 320.0f

// One line of text, prepared once: parsing text for the screen on every frame would waste time.
static C2D_Text prepare(C2D_TextBuf buffer, const char* words) {
    C2D_Text text;
    C2D_TextParse(&text, buffer, words);
    C2D_TextOptimize(&text);
    return text;
}

int main(void) {
    gfxInitDefault();
    C3D_Init(C3D_DEFAULT_CMDBUF_SIZE);
    C2D_Init(C2D_DEFAULT_MAX_OBJECTS);
    C2D_Prepare();

    C3D_RenderTarget* top = C2D_CreateScreenTarget(GFX_TOP, GFX_LEFT);
    C3D_RenderTarget* bottom = C2D_CreateScreenTarget(GFX_BOTTOM, GFX_LEFT);

    C2D_TextBuf buffer = C2D_TextBufNew(1024);
    C2D_Text name = prepare(buffer, S_APP_NAME);
    C2D_Text version = prepare(buffer, S_VERSION_LABEL " " SCALENOTE_VERSION);
    C2D_Text none = prepare(buffer, S_NO_PAGES);
    C2D_Text hint = prepare(buffer, S_NO_PAGES_HINT);
    C2D_Text quit = prepare(buffer, S_QUIT_HINT);

    while (aptMainLoop()) {
        hidScanInput();
        u32 pressed = hidKeysDown();
        if (pressed & (KEY_START | KEY_B)) break;

        C3D_FrameBegin(C3D_FRAME_SYNCDRAW);

        C2D_TargetClear(top, COLOUR_BG);
        C2D_SceneBegin(top);
        C2D_DrawText(&name, C2D_WithColor | C2D_AlignCenter, TOP_WIDTH / 2, 90.0f, 0.0f, 1.0f, 1.0f, COLOUR_ACCENT);
        C2D_DrawText(&version, C2D_WithColor | C2D_AlignCenter, TOP_WIDTH / 2, 130.0f, 0.0f, 0.5f, 0.5f, COLOUR_SOFT);

        C2D_TargetClear(bottom, COLOUR_BG);
        C2D_SceneBegin(bottom);
        C2D_DrawText(&none, C2D_WithColor, 16.0f, 24.0f, 0.0f, 0.6f, 0.6f, COLOUR_TEXT);
        C2D_DrawText(&hint, C2D_WithColor | C2D_WordWrap, 16.0f, 56.0f, 0.0f, 0.5f, 0.5f, COLOUR_SOFT, BOTTOM_WIDTH - 32.0f);
        C2D_DrawText(&quit, C2D_WithColor, 16.0f, 212.0f, 0.0f, 0.5f, 0.5f, COLOUR_SOFT);

        C3D_FrameEnd(0);
    }

    C2D_TextBufDelete(buffer);
    C2D_Fini();
    C3D_Fini();
    gfxExit();
    return 0;
}
