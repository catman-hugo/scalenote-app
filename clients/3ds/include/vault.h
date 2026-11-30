// The notes folder on the SD card: the same folders and pages as on the laptop (the part chosen
// to keep on the 3DS), listed the way the laptop lists them, with each folder's icon and colour.
#ifndef SCALENOTE_VAULT_H
#define SCALENOTE_VAULT_H

#include <stdbool.h>
#include <stddef.h>

// Where the notes are. The tests on a computer point this somewhere else.
#ifndef VAULT_ROOT
#define VAULT_ROOT "sdmc:/3ds/ScaleNote/vault"
#endif

#define VAULT_MAX_NAME 256
#define VAULT_MAX_PATH 768
#define VAULT_MAX_ENTRIES 2000

typedef enum { ENTRY_FOLDER, ENTRY_PAGE } EntryKind;

// The icon styles and colours of a folder, as in web/foldericons.js.
typedef enum { STYLE_FOLDER, STYLE_NOTEBOOK, STYLE_LINE } FolderStyle;

typedef struct {
    EntryKind kind;
    char name[VAULT_MAX_NAME];   // the file or folder name
    char title[VAULT_MAX_NAME];  // what is shown: a page without ".md"
    FolderStyle style;
    int colour;                  // an index into VAULT_COLOURS, or -1 for the normal text colour
} Entry;

typedef struct {
    const char* name;
    unsigned rgb;  // 0xRRGGBB
} NamedColour;

extern const NamedColour VAULT_COLOURS[16];

// Folder icons and colours, read once from .scalenote/folder-icons.json.
typedef struct FolderLooks FolderLooks;
FolderLooks* looks_load(const char* root);
void looks_free(FolderLooks* looks);
// The look of the folder at `path` (relative, like "School/Maths"). Defaults when it has none.
void looks_find(const FolderLooks* looks, const char* path, FolderStyle* style, int* colour);
// For the tests: reads the file's text instead of the file.
FolderLooks* looks_from_text(const char* text, size_t length);

// Lists folder `folder` (relative to `root`; "" is the top). Folders first, then pages, each by
// name ignoring case, like the laptop. Hidden names, the top "attachments" folder and anything
// that is not a folder or a .md page are left out. Returns how many were written to `out`.
size_t vault_list(const char* root, const char* folder, const FolderLooks* looks, Entry* out, size_t max);

// Reads a whole file of at most `limit` bytes. The text gets a closing '\0'. NULL on failure.
char* vault_read(const char* path, size_t limit, size_t* length);

#endif
