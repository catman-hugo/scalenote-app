// Reading JSON files (drawings and folder colours) with jsmn, a small parser that only marks where
// each value is in the text. The files may come from another device, so every read has a limit and
// a value of the wrong kind is treated as missing.
#ifndef SCALENOTE_JSON_H
#define SCALENOTE_JSON_H

#include <stdbool.h>
#include <stddef.h>

// Only the types and declarations here; the parser itself is built once, in json.c.
// Each token keeps a link to the one it is inside (jsmn's own option). Without it, jsmn looks back
// through every earlier point of a line each time a point ends, so a long line costs the square of
// its length: a 1.3 MB drawing took seconds to open on the 3DS. Set the same way in json.c.
#ifndef JSMN_PARENT_LINKS
#define JSMN_PARENT_LINKS
#endif
#define JSMN_HEADER
#include "../vendor/jsmn.h"

typedef struct {
    const char* text;
    jsmntok_t* tokens;
    int count;
} Json;

// Parses `text` (`length` bytes). At most `max_tokens` values; more makes it fail.
bool json_parse(Json* json, const char* text, size_t length, int max_tokens);
void json_free(Json* json);

// The index just after value `i` and everything inside it.
int json_skip(const Json* json, int i);
// In object `object`, the index of the value of `key`, or -1.
int json_get(const Json* json, int object, const char* key);
// Whether value `i` is the string `word`.
bool json_is(const Json* json, int i, const char* word);
// A number, or false when `i` is not one.
bool json_number(const Json* json, int i, double* out);
// A string copied into `out` (UTF-8, at most `size - 1` bytes, cut at a whole character),
// with \n, \", \\, \/, \t and \uXXXX turned into their characters. False when `i` is not a string.
bool json_string(const Json* json, int i, char* out, size_t size);
// The n-th element of array `array`, or -1.
int json_at(const Json* json, int array, int n);

#endif
