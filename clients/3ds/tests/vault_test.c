// Tests for listing the notes folder (source/vault.c), in a folder made for the test.
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "check.h"
#include "vault.h"

int failures = 0;

static void make(const char* path, bool folder) {
    char full[VAULT_MAX_PATH];
    snprintf(full, sizeof full, "%s/%s", VAULT_ROOT, path);
    if (folder) {
        mkdir(full, 0700);
    } else {
        FILE* file = fopen(full, "w");
        if (file) { fputs("# x\n", file); fclose(file); }
    }
}

int main(void) {
    make("School", true);
    make("art", true);
    make("School/Maths", true);
    make("attachments", true);
    make(".scalenote", true);
    make(".hidden.md", false);
    make("beta.md", false);
    make("Alpha.md", false);
    make("notes.txt", false);
    make("Alpha.canvas.json", false);
    make("School/attachments", true);  // only the top attachments folder is hidden
    make("School/Lesson.md", false);
    make(".scalenote/folder-icons.json", false);
    char icons[VAULT_MAX_PATH];
    snprintf(icons, sizeof icons, "%s/.scalenote/folder-icons.json", VAULT_ROOT);
    FILE* file = fopen(icons, "w");
    fputs("{\"format\":1,\"icons\":{\"School/Maths\":{\"style\":\"line\",\"colour\":\"teal\"}}}", file);
    fclose(file);

    Entry* entries = calloc(VAULT_MAX_ENTRIES, sizeof *entries);
    FolderLooks* looks = looks_load(VAULT_ROOT);
    size_t n = vault_list(VAULT_ROOT, "", looks, entries, VAULT_MAX_ENTRIES);
    // Folders first (art, School), then pages (Alpha, beta), each ignoring case.
    CHECK(n == 4);
    if (n == 4) {
        CHECK(strcmp(entries[0].name, "art") == 0 && entries[0].kind == ENTRY_FOLDER);
        CHECK(strcmp(entries[1].name, "School") == 0);
        CHECK(strcmp(entries[2].title, "Alpha") == 0 && entries[2].kind == ENTRY_PAGE);
        CHECK(strcmp(entries[3].title, "beta") == 0);
    }
    n = vault_list(VAULT_ROOT, "School", looks, entries, VAULT_MAX_ENTRIES);
    CHECK(n == 3);
    if (n == 3) {
        CHECK(strcmp(entries[0].name, "attachments") == 0);
        CHECK(strcmp(entries[1].name, "Maths") == 0 && entries[1].style == STYLE_LINE && entries[1].colour == 13);
        CHECK(strcmp(entries[2].title, "Lesson") == 0);
    }
    // A path that leaves the notes folder lists nothing.
    CHECK(vault_list(VAULT_ROOT, "../", looks, entries, VAULT_MAX_ENTRIES) == 0);
    CHECK(vault_list(VAULT_ROOT, "School/../..", looks, entries, VAULT_MAX_ENTRIES) == 0);
    CHECK(vault_list(VAULT_ROOT, "Missing", looks, entries, VAULT_MAX_ENTRIES) == 0);
    // Never more than asked for.
    CHECK(vault_list(VAULT_ROOT, "", looks, entries, 2) == 2);
    // Reading a file with a limit.
    size_t length = 0;
    char page[VAULT_MAX_PATH];
    snprintf(page, sizeof page, "%s/Alpha.md", VAULT_ROOT);
    char* text = vault_read(page, 100, &length);
    CHECK(text && length == 4 && strcmp(text, "# x\n") == 0);
    free(text);
    CHECK(vault_read(page, 3, &length) == NULL);
    looks_free(looks);
    free(entries);
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("vault tests passed\n");
    return 0;
}
