// Ink drawn on the 3DS (0.9.1): strokes on a page's drawing, kept on the SD card until the next
// sync sends them to the computer. They are kept apart from the page's own drawing file on
// purpose: a sync replaces that file with the computer's copy, which would throw a stroke away
// that was not sent yet. The page shows the drawing and the waiting strokes together.
//
// What is kept is one small file per drawing, named after a hash of the drawing's path:
//   scalenote-3ds-ink 1
//   <the drawing's path, like Year 1/Biology.canvas.json>
//   {"format":2,"items":[ ...strokes... ]}
// The last part is exactly what the computer is sent. The computer checks every stroke itself
// (src-tauri/core/src/sync/readerink.rs); this side only keeps what it draws within the same
// limits, so a stroke is never refused for its size after the work was done.
#ifndef SCALENOTE_INK_H
#define SCALENOTE_INK_H

#include <stdbool.h>
#include <stddef.h>

#include "canvas.h"

#ifndef INK_ROOT
#define INK_ROOT "sdmc:/3ds/ScaleNote/ink"
#endif

// The same limits as the computer's (readerink.rs), kept a little lower so the 3DS never builds
// something the computer would refuse.
#define INK_MAX_STROKES 2000
#define INK_MAX_POINTS_PER_STROKE 4000
#define INK_MAX_POINTS 200000
#define INK_PATH_MAX 768

// The ink waiting for one drawing.
typedef struct {
    ItemList strokes;
    int points;  // all points of all strokes
} Ink;

void ink_free(Ink* ink);

// A stroke is added from `count` points in sheet units. False when a limit is passed (the stroke
// is then not added) or there is no memory.
bool ink_add(Ink* ink, ItemKind tool, int colour, float width, const Point* points, int count);
// Takes back the last stroke. False when there is none.
bool ink_undo(Ink* ink);
// Takes back every stroke the point (x, y) touches, within `radius`. Returns how many.
int ink_erase_at(Ink* ink, float x, float y, float radius);

// The strokes as the text the computer is sent. Free it with free(). NULL when empty or no memory.
char* ink_body(const Ink* ink, size_t* length);

// Reads and writes the waiting ink of the drawing at `canvas_path` (relative to the notes, like
// "Year 1/Biology.canvas.json"). `ink_load` gives an empty Ink when there is none. `ink_save`
// removes the file when there is no stroke left.
bool ink_load(const char* canvas_path, Ink* ink);
bool ink_save(const char* canvas_path, const Ink* ink);
// Forgets what was waiting for that drawing (after the computer took it).
void ink_forget(const char* canvas_path);

// Every drawing with ink waiting: the paths, one per slot of `paths`. Returns how many.
size_t ink_waiting(char paths[][INK_PATH_MAX], size_t max);

#endif
