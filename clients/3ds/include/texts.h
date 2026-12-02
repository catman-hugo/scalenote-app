// Every sentence the 3DS app shows, in one place, so the app can be translated later
// (the same rule as web/strings.js for the other apps).
#ifndef SCALENOTE_TEXTS_H
#define SCALENOTE_TEXTS_H

#define S_APP_NAME "ScaleNote"
#define S_VERSION "Version %s"
#define S_TOP_FOLDER "All notes"

// The list of folders and pages.
#define S_EMPTY "No notes on this 3DS yet."
#define S_EMPTY_HINT "Until sync arrives, copy notes from your laptop's notes folder to 3ds/ScaleNote/vault on the SD card, in the same folders."
#define S_EMPTY_FOLDER "This folder is empty."
#define S_COUNT_ONE "1 item"
#define S_COUNT "%u items"
#define S_LIST_HINT "A: open   B: back   SELECT: about   START: quit"
#define S_FOLDER_KIND "Folder"
#define S_PAGE_KIND "Page"

// Reading a page.
#define S_PAGE_UNREADABLE "This page could not be opened. It may be too big for the 3DS or not be a page."
#define S_PICTURE_MISSING "(This picture could not be shown.)"
#define S_PDF "(A PDF: open it on the laptop, or add it as pictures to read it here.)"
#define S_REGION_MISSING "(This drawing could not be found.)"
#define S_ANIMATION_MISSING "(This animation could not be found.)"
#define S_DRAWING_PARTIAL "Part of this page's drawing could not be read."
#define S_STEP "Step %d of %d"
#define S_ZOOM "Text at %d%%"
// The button in the bottom right corner that switches between a page's text and its drawing.
#define S_TO_DRAWING "Y  Drawing"
#define S_TO_TEXT "Y  Text"

// Looking at a picture or drawing on its own.
#define S_VIEW_HINT "Circle pad: move   L/R: zoom"
#define S_NO_DRAWING "This page has no drawing."

// About.
#define S_ABOUT_TITLE "About ScaleNote"
#define S_LICENCE "Free software under the GNU AGPL 3.0 or later, with extra terms (NOTICE.md). No warranty."
#define S_ORIGIN "Started by catman-hugo: github.com/catman-hugo/scalenote-app"
#define S_CONTROLS \
    "Reading a page:\n" \
    "Circle pad, D-pad up/down or a drag on the bottom screen: scroll\n" \
    "L / R: smaller / larger text\n" \
    "ZL / ZR: previous / next page in the folder (New 3DS)\n" \
    "D-pad left/right: previous / next step of an animation\n" \
    "A or a tap on a picture or drawing: look at it closer\n" \
    "Y or the button in the corner: switch between the text and the drawing\n" \
    "B: back to the folder"
#define S_ABOUT_HINT "B: back"

#endif
