// Updating the 3DS app from inside the app (0.8.1): which release is newer, where its file is,
// and whether a downloaded file really is the one the build service signed. Nothing here touches
// the network or the screens, so the tests run it on a computer.
//
// Everything from the network is untrusted. Only the signature decides what may be installed.
#ifndef SCALENOTE_UPDATE_H
#define SCALENOTE_UPDATE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define UPDATE_RELEASES_URL "https://api.github.com/repos/catman-hugo/scalenote-app/releases?per_page=10"
#define UPDATE_DOWNLOAD_URL "https://github.com/catman-hugo/scalenote-app/releases/download"
// The public half of the key the release files are signed with: the same key as the computer
// app's (src-tauri/tauri.conf.json; tests/update_test.c checks that the two still match).
#define UPDATE_PUBLIC_KEY "RWTUDBxUid7XJv4zN1OLdzhic69ueSXNp26R8eFDIQED1LP5Vyss/wMC"

#define UPDATE_LIST_LIMIT (1024 * 1024)
#define UPDATE_FILE_LIMIT (8 * 1024 * 1024)
#define UPDATE_SIGNATURE_LIMIT 2048
// A release's latest.json: for each kind of file, where it is and its signature.
#define UPDATE_MANIFEST_NAME "latest.json"
#define UPDATE_MANIFEST_LIMIT (64 * 1024)

typedef struct {
    char version[24];  // "0.8.2", or empty when nothing newer was found
    char notes[1024];  // what changed, as plain lines
} Release;

// "1.2.3" or "v1.2.3" and nothing else.
bool update_parse_version(const char* text, int out[3]);

// Reads GitHub's list of releases and picks the newest one above `current` that has a file of
// this `kind` ("cia" or "3dsx") and a latest.json. False when the list could not be read.
bool update_pick(const char* json, size_t length, const char* current, const char* kind, Release* out);

// "ScaleNote_0.8.2_3ds.cia".
bool update_file_name(char* out, size_t size, const char* version, const char* kind);

// Copies the signature for this `kind` out of a release's latest.json. False when it has none.
bool update_signature(const char* json, size_t length, const char* kind, char* out, size_t size);

// Whether `data` is signed by `public_key`, and the signature was made for a file called `name`.
// The name holds the version, so an older signed file cannot be passed off as a newer one.
// `signature` is as latest.json has it (base64 of a minisign signature).
bool update_verify(const uint8_t* data, size_t size, const char* signature, size_t signature_size,
                   const char* public_key, const char* name);

#endif
