#include "ink.h"

#include <dirent.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "platform.h"
#include "sha256.h"
#include "text.h"
#include "vault.h"

#define HEADER "scalenote-3ds-ink 1\n"
#define FILE_LIMIT (8 * 1024 * 1024)

void ink_free(Ink* ink) {
    for (int i = 0; i < ink->strokes.count; i++) free(ink->strokes.items[i].points);
    free(ink->strokes.items);
    memset(ink, 0, sizeof *ink);
}

static void set_bounds(Item* item) {
    item->left = item->right = item->points[0].x;
    item->top = item->bottom = item->points[0].y;
    for (int i = 1; i < item->count; i++) {
        const Point* p = &item->points[i];
        if (p->x < item->left) item->left = p->x;
        if (p->x > item->right) item->right = p->x;
        if (p->y < item->top) item->top = p->y;
        if (p->y > item->bottom) item->bottom = p->y;
    }
}

bool ink_add(Ink* ink, ItemKind tool, int colour, float width, const Point* points, int count) {
    if ((tool != ITEM_PEN && tool != ITEM_HIGHLIGHTER) || count <= 0 || count > INK_MAX_POINTS_PER_STROKE) return false;
    if (colour < 0 || colour >= PEN_COLOUR_COUNT || !(width > 0.0f && width <= 100.0f)) return false;
    if (ink->strokes.count >= INK_MAX_STROKES || ink->points + count > INK_MAX_POINTS) return false;
    Item* grown = realloc(ink->strokes.items, (size_t)(ink->strokes.count + 1) * sizeof *grown);
    if (!grown) return false;
    ink->strokes.items = grown;
    Item* item = &grown[ink->strokes.count];
    memset(item, 0, sizeof *item);
    item->points = malloc((size_t)count * sizeof *item->points);
    if (!item->points) return false;
    for (int i = 0; i < count; i++) {
        item->points[i] = points[i];
        // The drawing format keeps pressure between 0 and 1; a stylus gives none, so 0.5.
        if (!(item->points[i].pressure >= 0.0f && item->points[i].pressure <= 1.0f)) item->points[i].pressure = 0.5f;
    }
    item->kind = tool;
    item->colour = colour;
    item->width = width;
    item->count = count;
    set_bounds(item);
    ink->strokes.count++;
    ink->points += count;
    return true;
}

static void drop(Ink* ink, int index) {
    ink->points -= ink->strokes.items[index].count;
    free(ink->strokes.items[index].points);
    memmove(&ink->strokes.items[index], &ink->strokes.items[index + 1], (size_t)(ink->strokes.count - index - 1) * sizeof(Item));
    ink->strokes.count--;
}

bool ink_undo(Ink* ink) {
    if (ink->strokes.count == 0) return false;
    drop(ink, ink->strokes.count - 1);
    return true;
}

static float distance_to_segment(float px, float py, const Point* a, const Point* b) {
    float dx = b->x - a->x, dy = b->y - a->y;
    float length2 = dx * dx + dy * dy;
    float t = length2 > 0 ? ((px - a->x) * dx + (py - a->y) * dy) / length2 : 0;
    if (t < 0) t = 0;
    if (t > 1) t = 1;
    float cx = a->x + t * dx - px, cy = a->y + t * dy - py;
    return sqrtf(cx * cx + cy * cy);
}

int ink_erase_at(Ink* ink, float x, float y, float radius) {
    int removed = 0;
    for (int i = ink->strokes.count - 1; i >= 0; i--) {
        const Item* item = &ink->strokes.items[i];
        float reach = radius + item->width / 2;
        if (x < item->left - reach || x > item->right + reach || y < item->top - reach || y > item->bottom + reach) continue;
        bool hit = false;
        if (item->count == 1) {
            float dx = item->points[0].x - x, dy = item->points[0].y - y;
            hit = sqrtf(dx * dx + dy * dy) <= reach;
        }
        for (int p = 1; p < item->count && !hit; p++) hit = distance_to_segment(x, y, &item->points[p - 1], &item->points[p]) <= reach;
        if (hit) {
            drop(ink, i);
            removed++;
        }
    }
    return removed;
}

// ---- the text the computer is sent ----

static bool put(char** out, size_t* length, size_t* size, const char* text, size_t n) {
    if (*length + n + 1 > *size) {
        size_t bigger = (*size ? *size * 2 : 4096);
        while (bigger < *length + n + 1) bigger *= 2;
        char* grown = realloc(*out, bigger);
        if (!grown) return false;
        *out = grown;
        *size = bigger;
    }
    memcpy(*out + *length, text, n);
    *length += n;
    (*out)[*length] = '\0';
    return true;
}

char* ink_body(const Ink* ink, size_t* length) {
    if (ink->strokes.count == 0) return NULL;
    char* out = NULL;
    size_t used = 0, size = 0;
    char piece[320];
    bool ok = put(&out, &used, &size, "{\"format\":2,\"items\":[", 21);
    for (int i = 0; i < ink->strokes.count && ok; i++) {
        const Item* item = &ink->strokes.items[i];
        int n = snprintf(piece, sizeof piece, "%s{\"tool\":\"%s\",\"color\":\"%s\",\"width\":%.1f,\"points\":[", i ? "," : "",
                         item->kind == ITEM_HIGHLIGHTER ? "highlighter" : "pen", PEN_NAMES[item->colour], (double)item->width);
        ok = n > 0 && (size_t)n < sizeof piece && put(&out, &used, &size, piece, (size_t)n);
        for (int p = 0; p < item->count && ok; p++) {
            n = snprintf(piece, sizeof piece, "%s[%.2f,%.2f,%.2f]", p ? "," : "", (double)item->points[p].x, (double)item->points[p].y,
                         (double)item->points[p].pressure);
            ok = n > 0 && (size_t)n < sizeof piece && put(&out, &used, &size, piece, (size_t)n);
        }
        ok = ok && put(&out, &used, &size, "]}", 2);
    }
    ok = ok && put(&out, &used, &size, "]}", 2);
    if (!ok) {
        free(out);
        return NULL;
    }
    *length = used;
    return out;
}

// ---- the file on the SD card ----

static bool file_of(const char* canvas_path, char* out, size_t size) {
    uint8_t hash[SHA256_LEN];
    sha256(canvas_path, strlen(canvas_path), hash);
    static const char digits[] = "0123456789abcdef";
    char name[2 * SHA256_LEN + 1];
    for (int i = 0; i < SHA256_LEN; i++) {
        name[2 * i] = digits[hash[i] >> 4];
        name[2 * i + 1] = digits[hash[i] & 15];
    }
    name[2 * SHA256_LEN] = '\0';
    return snprintf(out, size, "%s/%s.txt", INK_ROOT, name) < (int)size;
}

static bool path_ok(const char* path) {
    size_t length = strlen(path);
    return length > 12 && length < INK_PATH_MAX && text_safe_path(path) && strcmp(path + length - 12, ".canvas.json") == 0;
}

// Splits a file's text into the path (copied to `path`) and the strokes' text. NULL when it is not
// a file of this kind.
static const char* split(const char* text, char* path) {
    size_t header = strlen(HEADER);
    if (strncmp(text, HEADER, header) != 0) return NULL;
    const char* end = strchr(text + header, '\n');
    if (!end || (size_t)(end - text - header) >= INK_PATH_MAX) return NULL;
    memcpy(path, text + header, (size_t)(end - text - header));
    path[end - text - header] = '\0';
    return path_ok(path) ? end + 1 : NULL;
}

bool ink_load(const char* canvas_path, Ink* ink) {
    memset(ink, 0, sizeof *ink);
    char file[VAULT_MAX_PATH];
    if (!path_ok(canvas_path) || !file_of(canvas_path, file, sizeof file)) return false;
    size_t length;
    char* text = vault_read(file, FILE_LIMIT, &length);
    if (!text) return true;  // nothing waiting
    char path[INK_PATH_MAX];
    const char* body = split(text, path);
    Drawing drawing;
    bool ok = body && strcmp(path, canvas_path) == 0 && canvas_parse(body, length - (size_t)(body - text), &drawing);
    if (ok) {
        // Take the strokes over, and keep only what this side would itself have drawn.
        for (int i = 0; i < drawing.items.count; i++) {
            const Item* item = &drawing.items.items[i];
            if ((item->kind == ITEM_PEN || item->kind == ITEM_HIGHLIGHTER) && item->count > 0) {
                ink_add(ink, item->kind, item->colour, item->width, item->points, item->count);
            }
        }
        canvas_free(&drawing);
    }
    free(text);
    return ok;
}

bool ink_save(const char* canvas_path, const Ink* ink) {
    char file[VAULT_MAX_PATH], temp[VAULT_MAX_PATH + 8];
    if (!path_ok(canvas_path) || !file_of(canvas_path, file, sizeof file)) return false;
    if (ink->strokes.count == 0) {
        remove(file);
        return true;
    }
    size_t length;
    char* body = ink_body(ink, &length);
    if (!body || !platform_make_parents(file)) {
        free(body);
        return false;
    }
    snprintf(temp, sizeof temp, "%s.tmp", file);
    FILE* out = fopen(temp, "wb");
    bool ok = out && fputs(HEADER, out) >= 0 && fputs(canvas_path, out) >= 0 && fputc('\n', out) != EOF && fwrite(body, 1, length, out) == length;
    if (out && fclose(out) != 0) ok = false;
    free(body);
    if (!ok || !platform_replace(temp, file)) {
        remove(temp);
        return false;
    }
    return true;
}

void ink_forget(const char* canvas_path) {
    char file[VAULT_MAX_PATH];
    if (path_ok(canvas_path) && file_of(canvas_path, file, sizeof file)) remove(file);
}

size_t ink_waiting(char paths[][INK_PATH_MAX], size_t max) {
    DIR* dir = opendir(INK_ROOT);
    if (!dir) return 0;
    size_t count = 0;
    struct dirent* item;
    while ((item = readdir(dir)) != NULL && count < max) {
        size_t name = strlen(item->d_name);
        if (name < 5 || strcmp(item->d_name + name - 4, ".txt") != 0) continue;
        char file[VAULT_MAX_PATH];
        if (snprintf(file, sizeof file, "%s/%s", INK_ROOT, item->d_name) >= (int)sizeof file) continue;
        size_t length;
        char* text = vault_read(file, FILE_LIMIT, &length);
        if (!text) continue;
        if (split(text, paths[count])) count++;
        free(text);
    }
    closedir(dir);
    return count;
}
