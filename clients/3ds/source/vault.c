#include "vault.h"

#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "json.h"
#include "text.h"

const NamedColour VAULT_COLOURS[16] = {
    {"blue", 0x2b7cd3}, {"yellow", 0xe8b400}, {"green", 0x2f9e44}, {"red", 0xd9453b},
    {"purple", 0x8a5cc0}, {"cyan", 0x12a4c4}, {"orange", 0xee8a1c}, {"magenta", 0xc8348f},
    {"blueMist", 0x8fa8d8}, {"purpleMist", 0xb09ad0}, {"tan", 0xc4a46a}, {"lemonLime", 0xa9c41a},
    {"apple", 0x5fb832}, {"teal", 0x1f9a8f}, {"redChalk", 0xe8837a}, {"silver", 0x9aa3ad},
};

#define LOOKS_MAX 5000
#define LOOKS_FILE_LIMIT (1024 * 1024)

typedef struct {
    char path[VAULT_MAX_PATH];
    FolderStyle style;
    int colour;
} Look;

struct FolderLooks {
    Look* list;
    size_t count;
};

static int colour_index(const char* name) {
    for (int i = 0; i < 16; i++) {
        if (strcmp(VAULT_COLOURS[i].name, name) == 0) return i;
    }
    return -1;
}

FolderLooks* looks_from_text(const char* text, size_t length) {
    FolderLooks* looks = calloc(1, sizeof *looks);
    if (!looks) return NULL;
    Json json;
    if (!json_parse(&json, text, length, 4 * LOOKS_MAX + 16)) return looks;
    double format = 0;
    int icons = json_get(&json, 0, "icons");
    // A newer format may mean something else; the folders are then shown plainly.
    if (!json_number(&json, json_get(&json, 0, "format"), &format) || format != 1 || icons < 0 || json.tokens[icons].type != JSMN_OBJECT) {
        json_free(&json);
        return looks;
    }
    int children = json.tokens[icons].size;
    looks->list = calloc((size_t)(children < LOOKS_MAX ? children : LOOKS_MAX) + 1, sizeof *looks->list);
    int i = icons + 1;
    for (int n = 0; n < children && looks->list && looks->count < LOOKS_MAX; n++) {
        int value = i + 1;
        Look look = {.style = STYLE_FOLDER, .colour = -1};
        char word[32];
        if (json_string(&json, i, look.path, sizeof look.path) && json.tokens[value].type == JSMN_OBJECT) {
            if (json_string(&json, json_get(&json, value, "style"), word, sizeof word)) {
                if (strcmp(word, "notebook") == 0) look.style = STYLE_NOTEBOOK;
                else if (strcmp(word, "line") == 0) look.style = STYLE_LINE;
            }
            if (json_string(&json, json_get(&json, value, "colour"), word, sizeof word)) look.colour = colour_index(word);
            looks->list[looks->count++] = look;
        }
        i = json_skip(&json, value);
    }
    json_free(&json);
    return looks;
}

FolderLooks* looks_load(const char* root) {
    char path[VAULT_MAX_PATH];
    snprintf(path, sizeof path, "%s/.scalenote/folder-icons.json", root);
    size_t length = 0;
    char* text = vault_read(path, LOOKS_FILE_LIMIT, &length);
    FolderLooks* looks = text ? looks_from_text(text, length) : calloc(1, sizeof(FolderLooks));
    free(text);
    return looks;
}

void looks_free(FolderLooks* looks) {
    if (!looks) return;
    free(looks->list);
    free(looks);
}

void looks_find(const FolderLooks* looks, const char* path, FolderStyle* style, int* colour) {
    *style = STYLE_FOLDER;
    *colour = -1;
    if (!looks) return;
    for (size_t i = 0; i < looks->count; i++) {
        if (strcmp(looks->list[i].path, path) == 0) {
            *style = looks->list[i].style;
            *colour = looks->list[i].colour;
            return;
        }
    }
}

static int compare_entries(const void* a, const void* b) {
    const Entry* x = a;
    const Entry* y = b;
    if (x->kind != y->kind) return x->kind == ENTRY_FOLDER ? -1 : 1;
    return text_compare_names(x->name, y->name);
}

size_t vault_list(const char* root, const char* folder, const FolderLooks* looks, Entry* out, size_t max) {
    char path[VAULT_MAX_PATH];
    if (*folder && !text_safe_path(folder)) return 0;
    if (!text_join(path, sizeof path, root, folder)) return 0;
    DIR* dir = opendir(path);
    if (!dir) return 0;
    size_t count = 0;
    struct dirent* item;
    while ((item = readdir(dir)) != NULL && count < max) {
        const char* name = item->d_name;
        if (name[0] == '.' || !text_safe_name(name) || strlen(name) >= VAULT_MAX_NAME) continue;
        if (!*folder && strcmp(name, "attachments") == 0) continue;
        char full[VAULT_MAX_PATH];
        if (!text_join(full, sizeof full, path, name)) continue;
        struct stat info;
        if (stat(full, &info) != 0) continue;
        Entry* entry = &out[count];
        memset(entry, 0, sizeof *entry);
        text_copy(entry->name, sizeof entry->name, name);
        if (S_ISDIR(info.st_mode)) {
            entry->kind = ENTRY_FOLDER;
            text_copy(entry->title, sizeof entry->title, name);
            char relative[VAULT_MAX_PATH];
            if (text_join(relative, sizeof relative, folder, name)) looks_find(looks, relative, &entry->style, &entry->colour);
            else entry->colour = -1;
        } else if (S_ISREG(info.st_mode) && text_ends_with(name, ".md")) {
            entry->kind = ENTRY_PAGE;
            text_copy_n(entry->title, sizeof entry->title, name, strlen(name) - 3);
            entry->colour = -1;
        } else {
            continue;
        }
        count++;
    }
    closedir(dir);
    qsort(out, count, sizeof *out, compare_entries);
    return count;
}

char* vault_read(const char* path, size_t limit, size_t* length) {
    FILE* file = fopen(path, "rb");
    if (!file) return NULL;
    char* text = NULL;
    if (fseek(file, 0, SEEK_END) == 0) {
        long size = ftell(file);
        if (size >= 0 && (size_t)size <= limit && fseek(file, 0, SEEK_SET) == 0) {
            text = malloc((size_t)size + 1);
            if (text && fread(text, 1, (size_t)size, file) == (size_t)size) {
                text[size] = '\0';
                *length = (size_t)size;
            } else {
                free(text);
                text = NULL;
            }
        }
    }
    fclose(file);
    return text;
}
