// Sync with a computer (0.8.0): the 3DS is a "reader" (sync/reader.rs on the computer). It pairs
// by scanning the QR code the computer shows, then fetches the folders and pages chosen for it
// there. It never sends notes back yet, and the computer refuses anything that would change its
// notes. Everything received is untrusted: paths are checked, sizes are limited, and each file's
// SHA-256 must match the list before it replaces anything.
//
// Kept in SYNC_ROOT, outside the notes folder: this 3DS's private key (`device.key`), the
// computer it is paired with (`computer.txt`) and the files it got last time (`received.txt`),
// so a page removed from the choices is removed here too, but never a file the 3DS did not get
// from the computer, or one that changed since.
#ifndef SCALENOTE_SYNC_H
#define SCALENOTE_SYNC_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifndef SYNC_ROOT
#define SYNC_ROOT "sdmc:/3ds/ScaleNote/sync"
#endif

#define SYNC_MAX_FILES 20000
#define SYNC_MAX_FILE (16u * 1024 * 1024)   // as the computer's MAX_READER_FILE
#define SYNC_MAX_LISTING (8u * 1024 * 1024)

typedef struct {
    char address[48];  // IPv4, as in the QR code
    uint16_t port;
    uint8_t key[32];   // the computer's public key
    char name[64];     // the computer's name, for showing
} Pairing;

typedef enum {
    SYNC_OK,
    SYNC_NOT_PAIRED,
    SYNC_BAD_CODE,       // the QR code is not a ScaleNote pairing code
    SYNC_NO_CONNECTION,  // the computer could not be reached
    SYNC_REFUSED,        // the computer did not accept this 3DS (not paired there, or an old code)
    SYNC_WRONG_DEVICE,   // another device answered
    SYNC_BUSY,           // the computer said no for now: paused, another sync, no notes open
    SYNC_DAMAGED,        // something arrived that is not what the protocol allows
    SYNC_NO_SPACE,       // a file could not be written on the SD card
    SYNC_NO_RANDOM,
} SyncResult;

typedef struct {
    int total;    // files on the list
    int done;     // files looked at so far
    int fetched;  // files fetched (new or changed)
    int removed;  // files removed because they are no longer chosen
    int ink_sent; // drawings the computer took new strokes for (0.9.1)
    int ink_kept; // drawings whose strokes the computer did not take; they stay here
} SyncProgress;

// Called after each file, so the screen can show how far it is. `path` is the file at hand.
typedef void (*SyncShow)(void* user, const SyncProgress* progress, const char* path);

// Reads a QR code's text: "SN3DS1 <ip>:<port> <key> <secret>". False for anything else.
bool sync_parse_qr(const char* text, size_t length, Pairing* out, uint8_t secret[32]);
// The computer this 3DS is paired with. False when there is none.
bool sync_load_pairing(Pairing* out);
// Pairs with the computer whose QR code was read.
SyncResult sync_pair(const char* qr_text, size_t length, Pairing* out);
// Fetches what is chosen for this 3DS into `vault` and removes what is no longer chosen.
SyncResult sync_run(const Pairing* pairing, const char* vault, SyncShow show, void* user, SyncProgress* progress);

// For the tests: whether a path from the computer may be written (see sync.c).
bool sync_path_ok(const char* path);

#endif
