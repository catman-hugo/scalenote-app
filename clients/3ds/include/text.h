// Small text helpers: safe copies that never cut a character in half, and checks on names that
// come from files (a name must never lead outside the notes folder).
#ifndef SCALENOTE_TEXT_H
#define SCALENOTE_TEXT_H

#include <stdbool.h>
#include <stddef.h>

// Writes the UTF-8 bytes of `code` to `out` (room for 4) and returns how many.
size_t text_utf8_encode(unsigned code, char* out);
// Cuts `text` (of `length` bytes) back so it does not end in the middle of a character.
void text_cut_utf8(char* text, size_t length);
// Copies at most `size - 1` bytes of `from` to `to`, cut at a whole character. Returns `to`.
char* text_copy(char* to, size_t size, const char* from);
// The same for the first `length` bytes of `from`.
char* text_copy_n(char* to, size_t size, const char* from, size_t length);
// Compares like the laptop's page list: by lower-case letters (A to Z only), then by bytes.
int text_compare_names(const char* a, const char* b);
// Whether `name` is a single safe file or folder name: not empty, no `/` or `\`, not `.` or `..`,
// no control characters.
bool text_safe_name(const char* name);
// Whether `path` is a safe path inside the notes folder: parts split by `/`, each a safe name.
bool text_safe_path(const char* path);
// Joins `a` and `b` with a `/` into `out`; an empty part adds no `/`. False when it does not fit.
bool text_join(char* out, size_t size, const char* a, const char* b);
// Joins folder `base` and the relative `path` (which may hold "." and "..") into `out`, as a path
// inside the notes folder. False when it would leave the notes folder or is not safe.
bool text_resolve(char* out, size_t size, const char* base, const char* path);
// Whether `text` ends with `ending`, ignoring A to Z case.
bool text_ends_with(const char* text, const char* ending);

#endif
