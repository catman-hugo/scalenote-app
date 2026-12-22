// Every sentence the 3DS app shows, in one place, so the app can be translated later
// (the same rule as web/strings.js for the other apps).
#ifndef SCALENOTE_TEXTS_H
#define SCALENOTE_TEXTS_H

#define S_APP_NAME "ScaleNote"
#define S_VERSION "Version %s"
#define S_TOP_FOLDER "All notes"

// The list of folders and pages.
#define S_EMPTY "No notes on this 3DS yet."
#define S_EMPTY_HINT "Press SELECT and choose Sync to pair with your computer. Or copy notes from your computer's notes folder to 3ds/ScaleNote/vault on the SD card, in the same folders."
#define S_EMPTY_FOLDER "This folder is empty."
#define S_COUNT_ONE "1 item"
#define S_COUNT "%u items"
#define S_LIST_HINT "A: open   B: back   SELECT: settings   START: quit"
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

// Writing on a page's drawing with the stylus (0.9.1).
#define S_WRITE_BUTTON "X  Write"
#define S_TOOL_PEN "Pen"
#define S_TOOL_HIGHLIGHTER "Highlighter"
#define S_TOOL_ERASER "Eraser"
#define S_WRITE_KEYS "A: tool  L/R: colour  Up/Down: width  Y: undo  B: back"
#define S_WRITE_FAILED "Could not save. Is the SD card full?"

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
    "B: back to the folder\n" \
    "SELECT: settings (sync, about, update)"
#define S_ABOUT_HINT "B: back"

// Settings (0.8.3): opened with SELECT.
#define S_SETTINGS_TITLE "Settings"
#define S_SETTINGS_SYNC "Sync"
#define S_SETTINGS_ABOUT "About"
#define S_SETTINGS_UPDATE "Update"
#define S_SETTINGS_KEYS "A or tap: open   B: back"

// Updating the app (0.8.1).
#define S_UPDATE_TITLE "Update"
#define S_UPDATE_NOTICE "ScaleNote %s is out (SELECT, then Update)"
#define S_UPDATE_YOURS "This 3DS: %s"
#define S_UPDATE_NEWEST "Newest: %s"
#define S_UPDATE_CHECKING "Checking..."
#define S_UPDATE_CURRENT "This is the newest version."
#define S_UPDATE_DOWNLOADING "Downloading: %u KB"
#define S_UPDATE_DONE "Updated. Press START on the folder list to close ScaleNote, then open it again."
#define S_UPDATE_NO_CONNECTION "Could not check for updates. Check the Wi-Fi, and that the date and time of the 3DS are right."
#define S_UPDATE_STOPPED "The download did not finish. Nothing was changed."
#define S_UPDATE_BAD_SIGNATURE "The downloaded file did not pass the check, so it was not installed."
#define S_UPDATE_NOT_WRITTEN "The new version could not be installed. Is the SD card full?"
#define S_UPDATE_NOT_FROM_HERE "This copy cannot replace itself. Start ScaleNote from the SD card or the HOME menu to update."
#define S_UPDATE_KEYS_NEWER "A: update now   B: back\nD-pad up/down: what changed\nX: check at start on or off"
#define S_UPDATE_KEYS "B: back\nX: check at start on or off"
#define S_UPDATE_KEYS_DONE "B: back"
#define S_UPDATE_AUTO_ON "Checks at start: on"
#define S_UPDATE_AUTO_OFF "Checks at start: off"

// Sync (0.8.0). The computer side is in Settings, Sync.
#define S_SYNC_TITLE "Sync"
#define S_SYNC_PAIRED "Paired with %s"
#define S_SYNC_NOT_PAIRED "Not paired with a computer yet."
#define S_SYNC_HOW "On the computer, open Settings, Sync, and choose Pair a 3DS. Then press X here and hold the code in front of the outer camera."
#define S_SYNC_CHOOSE "The pages this 3DS gets are chosen on the computer, in Settings, Sync."
#define S_SYNC_KEYS "A: sync now   X: pair again   B: back"
#define S_SYNC_KEYS_UNPAIRED "X: pair with a computer   B: back"
#define S_SYNCING "Syncing: %d of %d"
#define S_SYNC_CONNECTING "Connecting to %s..."
#define S_SYNC_DONE "Done: %d new or changed, %d removed."
#define S_SYNC_SAME "Done: everything was already here."
#define S_SYNC_INK_SENT " Writing sent for %d page(s)."
#define S_SYNC_INK_KEPT " Writing for %d page(s) stays on this 3DS: the page may not be chosen for it, or the computer's ScaleNote is older than 0.9.1."
#define S_SYNC_NOT_PAIRED_ERROR "Not paired with a computer yet. Press X to pair."
#define S_SYNC_BAD_CODE "That is not a ScaleNote pairing code."
#define S_SYNC_NO_CONNECTION "The computer could not be reached. Check that both are on the same Wi-Fi and ScaleNote is open on the computer."
#define S_SYNC_REFUSED "The computer did not accept this 3DS. Pair again with a new code."
#define S_SYNC_WRONG_DEVICE "Another device answered at that address. Pair again."
#define S_SYNC_BUSY "The computer is busy, or sync is paused there. Try again in a moment."
#define S_SYNC_DAMAGED "Something arrived damaged and was not kept. Try again."
#define S_SYNC_NO_SPACE "A file could not be written. Is the SD card full?"
#define S_SYNC_NO_RANDOM "The 3DS could not make a key. Restart ScaleNote and try again."
#define S_SCAN_TITLE "Pair with a computer"
#define S_SCAN_HINT "Hold the code on the computer in front of the outer camera, about 20 cm away, and keep still."
#define S_SCAN_KEYS "B: cancel"
#define S_SCAN_NO_CAMERA "The camera could not be started."
#define S_SCAN_NO_PICTURE "The camera gives no picture. Press B and try again."
#define S_PAIRING "Pairing..."
#define S_PAIRED "Paired with %s. Choose its pages on the computer, then press A to sync."

#endif
