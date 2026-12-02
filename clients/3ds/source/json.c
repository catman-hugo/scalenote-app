// The jsmn parser itself, strict (no keys without quotes, no bare words), built here once.
#define JSMN_STRICT
#define JSMN_PARENT_LINKS  // see json.h
#include "../vendor/jsmn.h"
#include "json.h"

#include <stdlib.h>
#include <string.h>

#include "text.h"

bool json_parse(Json* json, const char* text, size_t length, int max_tokens) {
    memset(json, 0, sizeof *json);
    jsmn_parser parser;
    // First count the values, so the token list is exactly as big as needed.
    jsmn_init(&parser);
    int count = jsmn_parse(&parser, text, length, NULL, 0);
    if (count <= 0 || count > max_tokens) return false;
    json->tokens = malloc((size_t)count * sizeof *json->tokens);
    if (!json->tokens) return false;
    jsmn_init(&parser);
    if (jsmn_parse(&parser, text, length, json->tokens, (unsigned)count) != count) {
        json_free(json);
        return false;
    }
    json->text = text;
    json->count = count;
    return true;
}

void json_free(Json* json) {
    free(json->tokens);
    memset(json, 0, sizeof *json);
}

int json_skip(const Json* json, int i) {
    // Walks forward over the value and all values inside it. `size` is the number of direct
    // children (for an object: keys, each followed by its value).
    int pending = 1;
    while (pending > 0 && i < json->count) {
        const jsmntok_t* t = &json->tokens[i];
        pending--;
        if (t->type == JSMN_OBJECT) pending += 2 * t->size;
        else if (t->type == JSMN_ARRAY) pending += t->size;
        i++;
    }
    return i;
}

bool json_is(const Json* json, int i, const char* word) {
    if (i < 0 || i >= json->count || json->tokens[i].type != JSMN_STRING) return false;
    const jsmntok_t* t = &json->tokens[i];
    size_t length = (size_t)(t->end - t->start);
    return strlen(word) == length && memcmp(json->text + t->start, word, length) == 0;
}

int json_get(const Json* json, int object, const char* key) {
    if (object < 0 || object >= json->count || json->tokens[object].type != JSMN_OBJECT) return -1;
    int children = json->tokens[object].size;
    int i = object + 1;
    for (int n = 0; n < children && i < json->count; n++) {
        int value = i + 1;
        if (json_is(json, i, key)) return value < json->count ? value : -1;
        i = json_skip(json, value);
    }
    return -1;
}

int json_at(const Json* json, int array, int n) {
    if (array < 0 || array >= json->count || json->tokens[array].type != JSMN_ARRAY) return -1;
    if (n < 0 || n >= json->tokens[array].size) return -1;
    int i = array + 1;
    for (int k = 0; k < n; k++) i = json_skip(json, i);
    return i < json->count ? i : -1;
}

bool json_number(const Json* json, int i, double* out) {
    if (i < 0 || i >= json->count || json->tokens[i].type != JSMN_PRIMITIVE) return false;
    const jsmntok_t* t = &json->tokens[i];
    char buffer[40];
    size_t length = (size_t)(t->end - t->start);
    if (length == 0 || length >= sizeof buffer) return false;
    memcpy(buffer, json->text + t->start, length);
    buffer[length] = '\0';
    char c = buffer[0];
    if (!(c == '-' || (c >= '0' && c <= '9'))) return false;  // true, false, null
    char* end = NULL;
    double value = strtod(buffer, &end);
    if (end != buffer + length) return false;
    *out = value;
    return true;
}

static int hex_value(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

bool json_string(const Json* json, int i, char* out, size_t size) {
    if (size == 0 || i < 0 || i >= json->count || json->tokens[i].type != JSMN_STRING) return false;
    const jsmntok_t* t = &json->tokens[i];
    const char* p = json->text + t->start;
    const char* end = json->text + t->end;
    size_t n = 0;
    while (p < end) {
        char piece[4];
        size_t piece_length = 1;
        if (*p != '\\') {
            piece[0] = *p++;
        } else if (p + 1 < end) {
            char e = p[1];
            p += 2;
            switch (e) {
                case 'n': piece[0] = '\n'; break;
                case 't': piece[0] = ' '; break;
                case 'r': piece[0] = ' '; break;
                case 'b': case 'f': piece[0] = ' '; break;
                case 'u': {
                    unsigned code = 0;
                    if (end - p < 4) { piece[0] = '?'; break; }
                    for (int k = 0; k < 4; k++) {
                        int h = hex_value(p[k]);
                        code = h < 0 ? 0xFFFD : code * 16 + (unsigned)h;
                        if (h < 0) break;
                    }
                    p += 4;
                    // Halves of a pair (characters beyond the first 65536) become one replacement
                    // character; the 3DS font cannot show them anyway.
                    if (code >= 0xD800 && code <= 0xDFFF) code = 0xFFFD;
                    piece_length = text_utf8_encode(code, piece);
                    break;
                }
                default: piece[0] = e; break;
            }
        } else {
            break;
        }
        if (n + piece_length >= size) break;
        memcpy(out + n, piece, piece_length);
        n += piece_length;
    }
    out[n] = '\0';
    text_cut_utf8(out, n);
    return true;
}
