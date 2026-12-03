#include "update.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../vendor/monocypher-ed25519.h"
#include "../vendor/monocypher.h"
#include "json.h"
#include "text.h"

#define MAX_TOKENS 60000
#define BODY_LIMIT (32 * 1024)

bool update_parse_version(const char* text, int out[3]) {
    if (*text == 'v') text++;
    for (int i = 0; i < 3; i++) {
        int value = 0, digits = 0;
        while (*text >= '0' && *text <= '9' && digits < 6) {
            value = value * 10 + (*text++ - '0');
            digits++;
        }
        if (!digits) return false;
        out[i] = value;
        if (i < 2 && *text++ != '.') return false;
    }
    return *text == '\0';
}

static int compare(const int a[3], const int b[3]) {
    for (int i = 0; i < 3; i++) {
        if (a[i] != b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
}

bool update_file_name(char* out, size_t size, const char* version, const char* kind) {
    int n = snprintf(out, size, "ScaleNote_%s_3ds.%s", version, kind);
    return n > 0 && (size_t)n < size;
}

static bool has_asset(const Json* json, int assets, const char* name) {
    for (int i = 0;; i++) {
        int asset = json_at(json, assets, i);
        if (asset < 0) return false;
        if (json_is(json, json_get(json, asset, "name"), name)) return true;
    }
}

// Lines about the other systems, which release notes mark like "Android:" (web/whatsnew.js).
static bool for_another_system(const char* line) {
    static const char* const marks[] = {"- Android", "- Windows", "- Linux", "- Computers"};
    for (size_t i = 0; i < sizeof marks / sizeof marks[0]; i++) {
        size_t length = strlen(marks[i]);
        if (strncmp(line, marks[i], length) == 0 && (line[length] == ':' || line[length] == ',' || strncmp(line + length, " and ", 5) == 0)) return true;
    }
    return false;
}

// The short list at the end of the notes ("<!-- In the app"), or the whole text without it, as
// plain lines. Only as many whole lines as fit.
static void plain_notes(char* body, char* out, size_t size) {
    out[0] = '\0';
    char* from = strstr(body, "<!-- In the app");
    if (from) {
        from = strchr(from, '\n');
        if (!from) return;
        char* end = strstr(from, "-->");
        if (end) *end = '\0';
    } else {
        from = body;
    }
    size_t used = 0;
    while (*from) {
        char* end = strchr(from, '\n');
        size_t length = end ? (size_t)(end - from) : strlen(from);
        char* next = from + length + (end ? 1 : 0);
        while (length && from[length - 1] == ' ') length--;
        from[length] = '\0';
        while (*from == '#') from++;
        while (*from == ' ') from++;
        length = strlen(from);
        if (length && strncmp(from, "<!--", 4) != 0 && !for_another_system(from)) {
            // The marks for bold and code are dropped.
            char line[256];
            size_t n = 0;
            for (const char* p = from; *p && n + 1 < sizeof line; p++) {
                if (*p != '*' && *p != '`') line[n++] = *p;
            }
            line[n] = '\0';
            text_cut_utf8(line, n);
            n = strlen(line);
            if (used + n + 2 > size) return;
            memcpy(out + used, line, n);
            used += n;
            out[used++] = '\n';
            out[used] = '\0';
        }
        from = next;
    }
}

bool update_pick(const char* text, size_t length, const char* current, const char* kind, Release* out) {
    memset(out, 0, sizeof *out);
    Json json;
    if (!json_parse(&json, text, length, MAX_TOKENS)) return false;
    if (json.tokens[0].type != JSMN_ARRAY) {
        json_free(&json);
        return false;  // GitHub answers with an object when it refuses, for example when asked too often
    }
    int best[3];
    bool known = update_parse_version(current, best);  // a build without a version never updates
    int chosen = -1;
    for (int i = 0; known; i++) {
        int release = json_at(&json, 0, i);
        if (release < 0) break;
        int draft = json_get(&json, release, "draft");
        if (draft >= 0 && text[json.tokens[draft].start] == 't') continue;
        char tag[24], name[64];
        int version[3];
        if (!json_string(&json, json_get(&json, release, "tag_name"), tag, sizeof tag)) continue;
        if (tag[0] != 'v' || !update_parse_version(tag, version) || compare(version, best) <= 0) continue;
        if (!update_file_name(name, sizeof name, tag + 1, kind)) continue;
        int assets = json_get(&json, release, "assets");
        if (!has_asset(&json, assets, name) || !has_asset(&json, assets, UPDATE_MANIFEST_NAME)) continue;
        memcpy(best, version, sizeof best);
        snprintf(out->version, sizeof out->version, "%s", tag + 1);
        chosen = release;
    }
    if (chosen >= 0) {
        char* body = malloc(BODY_LIMIT);
        if (body && json_string(&json, json_get(&json, chosen, "body"), body, BODY_LIMIT)) {
            plain_notes(body, out->notes, sizeof out->notes);
        }
        free(body);
    }
    json_free(&json);
    return true;
}

bool update_signature(const char* text, size_t length, const char* kind, char* out, size_t size) {
    char platform[16];
    snprintf(platform, sizeof platform, "3ds-%s", kind);
    Json json;
    if (!size || !json_parse(&json, text, length, MAX_TOKENS)) return false;
    int entry = json_get(&json, json_get(&json, 0, "platforms"), platform);
    bool found = entry >= 0 && json_string(&json, json_get(&json, entry, "signature"), out, size) && out[0];
    json_free(&json);
    return found;
}

// Standard base64, ignoring line ends. Returns the number of bytes, or -1.
static int base64(const char* in, size_t length, uint8_t* out, size_t size) {
    uint32_t bits = 0;
    int held = 0;
    size_t n = 0;
    bool ended = false;
    for (size_t i = 0; i < length; i++) {
        char c = in[i];
        int value;
        if (c == '\n' || c == '\r') continue;
        if (c == '=') { ended = true; continue; }
        if (c >= 'A' && c <= 'Z') value = c - 'A';
        else if (c >= 'a' && c <= 'z') value = c - 'a' + 26;
        else if (c >= '0' && c <= '9') value = c - '0' + 52;
        else if (c == '+') value = 62;
        else if (c == '/') value = 63;
        else return -1;
        if (ended) return -1;
        bits = ((bits << 6) | (uint32_t)value) & 0xffffff;
        held += 6;
        if (held >= 8) {
            held -= 8;
            if (n >= size) return -1;
            out[n++] = (uint8_t)(bits >> held);
        }
    }
    return (int)n;
}

// Cuts the next line off `*rest`, or returns NULL.
static char* next_line(char** rest) {
    char* line = *rest;
    if (!line || !*line) return NULL;
    char* end = strchr(line, '\n');
    if (end) *end = '\0';
    *rest = end ? end + 1 : NULL;
    return line;
}

bool update_verify(const uint8_t* data, size_t size, const char* signature, size_t signature_size,
                   const char* public_key, const char* name) {
    static const char trusted[] = "trusted comment: ";
    uint8_t key[42];  // "Ed", 8 bytes of key number, the key
    if (base64(public_key, strlen(public_key), key, sizeof key) != (int)sizeof key || memcmp(key, "Ed", 2) != 0) return false;
    char text[UPDATE_SIGNATURE_LIMIT];
    int length = base64(signature, signature_size, (uint8_t*)text, sizeof text - 1);
    if (length <= 0) return false;
    text[length] = '\0';
    char* rest = text;
    char* untrusted = next_line(&rest);
    char* first = next_line(&rest);
    char* comment = next_line(&rest);
    char* second = next_line(&rest);
    if (!untrusted || !first || !comment || !second) return false;
    // "ED": the signature is over the BLAKE2b-512 of the file, as minisign and Tauri make it.
    uint8_t signed_file[74], global[64];
    if (base64(first, strlen(first), signed_file, sizeof signed_file) != (int)sizeof signed_file) return false;
    if (memcmp(signed_file, "ED", 2) != 0 || memcmp(signed_file + 2, key + 2, 8) != 0) return false;
    uint8_t hash[64];
    crypto_blake2b(hash, sizeof hash, data, size);
    if (crypto_ed25519_check(signed_file + 10, key + 10, hash, sizeof hash) != 0) return false;
    // The second signature covers the first one and the comment, which names the file.
    if (strncmp(comment, trusted, sizeof trusted - 1) != 0) return false;
    comment += sizeof trusted - 1;
    size_t comment_length = strlen(comment);
    uint8_t message[64 + 512];
    if (comment_length > 512) return false;
    memcpy(message, signed_file + 10, 64);
    memcpy(message + 64, comment, comment_length);
    if (base64(second, strlen(second), global, sizeof global) != (int)sizeof global) return false;
    if (crypto_ed25519_check(global, key + 10, message, 64 + comment_length) != 0) return false;
    const char* file = strstr(comment, "\tfile:");
    return file && strcmp(file + 6, name) == 0;
}
