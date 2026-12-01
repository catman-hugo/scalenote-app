#include "text.h"

#include <stdio.h>
#include <string.h>

size_t text_utf8_encode(unsigned code, char* out) {
    if (code < 0x80) { out[0] = (char)code; return 1; }
    if (code < 0x800) {
        out[0] = (char)(0xC0 | (code >> 6));
        out[1] = (char)(0x80 | (code & 0x3F));
        return 2;
    }
    if (code > 0xFFFF) code = 0xFFFD;
    out[0] = (char)(0xE0 | (code >> 12));
    out[1] = (char)(0x80 | ((code >> 6) & 0x3F));
    out[2] = (char)(0x80 | (code & 0x3F));
    return 3;
}

void text_cut_utf8(char* text, size_t length) {
    // Step back over continuation bytes to the start of the last character, then keep that
    // character only if all of its bytes are there.
    size_t start = length;
    while (start > 0 && ((unsigned char)text[start - 1] & 0xC0) == 0x80) start--;
    if (start == 0) { text[length] = '\0'; return; }
    unsigned char lead = (unsigned char)text[start - 1];
    size_t need = lead < 0x80 ? 1 : lead >= 0xF0 ? 4 : lead >= 0xE0 ? 3 : lead >= 0xC0 ? 2 : 1;
    if (length - (start - 1) < need) length = start - 1;
    text[length] = '\0';
}

char* text_copy_n(char* to, size_t size, const char* from, size_t length) {
    if (size == 0) return to;
    if (length >= size) length = size - 1;
    memcpy(to, from, length);
    text_cut_utf8(to, length);
    return to;
}

char* text_copy(char* to, size_t size, const char* from) {
    return text_copy_n(to, size, from, strlen(from));
}

static int lower(int c) {
    return c >= 'A' && c <= 'Z' ? c - 'A' + 'a' : c;
}

int text_compare_names(const char* a, const char* b) {
    for (; *a && *b; a++, b++) {
        int x = lower((unsigned char)*a), y = lower((unsigned char)*b);
        if (x != y) return x - y;
    }
    return (unsigned char)*a - (unsigned char)*b;
}

bool text_safe_name(const char* name) {
    if (!name[0] || strcmp(name, ".") == 0 || strcmp(name, "..") == 0) return false;
    for (const char* p = name; *p; p++) {
        unsigned char c = (unsigned char)*p;
        if (c < 0x20 || c == '/' || c == '\\' || c == ':') return false;
    }
    return true;
}

bool text_safe_path(const char* path) {
    char part[256];
    const char* p = path;
    if (!*p) return false;
    while (*p) {
        const char* slash = strchr(p, '/');
        size_t length = slash ? (size_t)(slash - p) : strlen(p);
        if (length == 0 || length >= sizeof part) return false;
        memcpy(part, p, length);
        part[length] = '\0';
        if (!text_safe_name(part)) return false;
        p += length;
        if (*p == '/') p++;
    }
    return true;
}

bool text_join(char* out, size_t size, const char* a, const char* b) {
    // Never a "/" next to an empty part: the 3DS's SD card cannot open "vault//Year 1" or
    // "vault/", although a computer can (0.7.9 showed an empty list because of this).
    int written = !*a ? snprintf(out, size, "%s", b) : !*b ? snprintf(out, size, "%s", a) : snprintf(out, size, "%s/%s", a, b);
    return written >= 0 && (size_t)written < size;
}

bool text_ends_with(const char* text, const char* ending) {
    size_t t = strlen(text), e = strlen(ending);
    if (e > t) return false;
    for (size_t i = 0; i < e; i++) {
        if (lower((unsigned char)text[t - e + i]) != lower((unsigned char)ending[i])) return false;
    }
    return true;
}

bool text_resolve(char* out, size_t size, const char* base, const char* path) {
    char joined[1024];
    if (path[0] == '/' || !text_join(joined, sizeof joined, base, path)) return false;
    // Walk the parts: "." stays, ".." goes back one part, but never above the notes folder.
    size_t n = 0;
    char* part = joined;
    while (part && *part) {
        char* slash = strchr(part, '/');
        if (slash) *slash = '\0';
        if (strcmp(part, "..") == 0) {
            if (n == 0) return false;
            while (n > 0 && out[n - 1] != '/') n--;
            if (n > 0) n--;
        } else if (part[0] && strcmp(part, ".") != 0) {
            if (!text_safe_name(part)) return false;
            size_t length = strlen(part);
            if (n + (n ? 1 : 0) + length + 1 > size) return false;
            if (n) out[n++] = '/';
            memcpy(out + n, part, length);
            n += length;
        }
        part = slash ? slash + 1 : NULL;
    }
    if (n == 0 || size == 0) return false;
    out[n] = '\0';
    return true;
}
