#include "sync.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "../vendor/monocypher.h"
#include "ink.h"
#include "link.h"
#include "platform.h"
#include "sha256.h"
#include "text.h"

// The requests and answers of the computer's sync/exchange.rs and sync/reader.rs.
#define KIND_READER_PAIR 0x05
#define KIND_READER_PAIRED 0x06
#define KIND_REFUSED 0xFF
#define KIND_LIST 0x30
#define KIND_GET 0x31
#define KIND_BYE 0x34
#define KIND_INK 0x37  // 0.9.1: add strokes to a drawing (sync/readerink.rs)
#define KIND_OK 0x40
#define KIND_LISTING 0x41
#define KIND_FILE 0x42
#define KIND_MISSING 0x43
#define KIND_CHANGED 0x44
#define KIND_NO 0x45
#define KIND_CHUNK 0x50
#define MAX_META 1200
#define QR_PREFIX "SN3DS1 "
#define MANIFEST_HEADER "scalenote-manifest 1"
#define RECEIVED_HEADER "scalenote-3ds-received 1"
#define PAIRING_HEADER "scalenote-3ds-pairing 1"
#define SETTINGS_FILE ".scalenote/folder-icons.json"
#define TEMP_SUFFIX ".sn-sync"
#define HASH_HEX 64
#define SYNC_PATH_MAX 1024

static uint8_t message[NOISE_MAX_PLAIN];

// ---- small helpers ----

static bool hex_to_bytes(const char* hex, uint8_t* out, size_t size) {
    for (size_t i = 0; i < size; i++) {
        unsigned value = 0;
        for (int k = 0; k < 2; k++) {
            char c = hex[2 * i + k];
            unsigned digit = c >= '0' && c <= '9' ? (unsigned)(c - '0') : c >= 'a' && c <= 'f' ? (unsigned)(c - 'a' + 10) : 16;
            if (digit > 15) return false;
            value = value * 16 + digit;
        }
        out[i] = (uint8_t)value;
    }
    return true;
}

static void bytes_to_hex(const uint8_t* bytes, size_t size, char* out) {
    static const char digits[] = "0123456789abcdef";
    for (size_t i = 0; i < size; i++) {
        out[2 * i] = digits[bytes[i] >> 4];
        out[2 * i + 1] = digits[bytes[i] & 15];
    }
    out[2 * size] = '\0';
}

static bool is_hash(const char* text, size_t length) {
    if (length != HASH_HEX) return false;
    for (size_t i = 0; i < length; i++) {
        char c = text[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    return true;
}

// Writes `text` to `path` through a temporary file, so a power cut never leaves half a file.
static bool write_whole(const char* path, const void* text, size_t size) {
    char temp[SYNC_PATH_MAX];
    if (snprintf(temp, sizeof temp, "%s%s", path, TEMP_SUFFIX) >= (int)sizeof temp || !platform_make_parents(path)) return false;
    FILE* file = fopen(temp, "wb");
    if (!file) return false;
    bool ok = fwrite(text, 1, size, file) == size;
    ok = fclose(file) == 0 && ok;
    return ok && platform_replace(temp, path);
}

static char* read_small(const char* path, size_t limit, size_t* size) {
    FILE* file = fopen(path, "rb");
    if (!file) return NULL;
    char* text = malloc(limit + 1);
    size_t got = text ? fread(text, 1, limit + 1, file) : 0;
    fclose(file);
    if (!text || got > limit) {
        free(text);
        return NULL;
    }
    text[got] = '\0';
    *size = got;
    return text;
}

// The SHA-256 of a file as hexadecimal; false when it cannot be read.
static bool hash_file(const char* path, char out[HASH_HEX + 1]) {
    FILE* file = fopen(path, "rb");
    if (!file) return false;
    Sha256 s;
    sha256_init(&s);
    static uint8_t block[16384];
    size_t got;
    while ((got = fread(block, 1, sizeof block, file)) > 0) sha256_update(&s, block, got);
    bool ok = !ferror(file);
    fclose(file);
    uint8_t digest[SHA256_LEN];
    sha256_final(&s, digest);
    bytes_to_hex(digest, SHA256_LEN, out);
    return ok;
}

// A path from the computer may be written when it is a plain path inside the notes folder, with
// no hidden part (except the folder colours), and not one of this app's temporary names.
bool sync_path_ok(const char* path) {
    if (strcmp(path, SETTINGS_FILE) == 0) return true;
    size_t length = strlen(path);
    if (length == 0 || length > 600 || path[length - 1] == '/' || !text_safe_path(path)) return false;
    if (length >= strlen(TEMP_SUFFIX) && strcmp(path + length - strlen(TEMP_SUFFIX), TEMP_SUFFIX) == 0) return false;
    for (const char* part = path; part; part = strchr(part, '/') ? strchr(part, '/') + 1 : NULL) {
        if (*part == '.') return false;
    }
    return true;
}

// ---- the QR code and the pairing ----

bool sync_parse_qr(const char* text, size_t length, Pairing* out, uint8_t secret[32]) {
    // "SN3DS1 " + address:port + " " + 64 hex + " " + 64 hex, nothing more.
    char copy[256];
    if (length >= sizeof copy || length < strlen(QR_PREFIX) || memcmp(text, QR_PREFIX, strlen(QR_PREFIX)) != 0) return false;
    memcpy(copy, text, length);
    copy[length] = '\0';
    if (strlen(copy) != length) return false;  // a zero byte inside
    char* address = copy + strlen(QR_PREFIX);
    char* key = strchr(address, ' ');
    if (!key) return false;
    *key++ = '\0';
    char* code = strchr(key, ' ');
    if (!code) return false;
    *code++ = '\0';
    if (strlen(key) != HASH_HEX || strlen(code) != HASH_HEX) return false;
    char* colon = strrchr(address, ':');
    if (!colon || colon == address) return false;
    *colon = '\0';
    char* end;
    long port = strtol(colon + 1, &end, 10);
    if (*end || port < 1 || port > 65535 || strlen(address) >= sizeof out->address) return false;
    // Only an IPv4 address: digits and dots, as the computer writes it.
    for (const char* p = address; *p; p++) {
        if (!((*p >= '0' && *p <= '9') || *p == '.')) return false;
    }
    memset(out, 0, sizeof *out);
    memcpy(out->address, address, strlen(address) + 1);  // its length was checked above
    out->port = (uint16_t)port;
    return hex_to_bytes(key, out->key, 32) && hex_to_bytes(code, secret, 32);
}

static bool save_pairing(const Pairing* p) {
    char key[HASH_HEX + 1], text[512];
    bytes_to_hex(p->key, 32, key);
    int length = snprintf(text, sizeof text, "%s\n%s %u\n%s\n%s\n", PAIRING_HEADER, p->address, p->port, key, p->name);
    return length > 0 && (size_t)length < sizeof text && write_whole(SYNC_ROOT "/computer.txt", text, (size_t)length);
}

bool sync_load_pairing(Pairing* out) {
    size_t size;
    char* text = read_small(SYNC_ROOT "/computer.txt", 1024, &size);
    if (!text) return false;
    char header[64], address[48], key[HASH_HEX + 1], name[64] = "";
    unsigned port = 0;
    bool ok = sscanf(text, "%63[^\n]\n%47s %u\n%64s\n%63[^\n]", header, address, &port, key, name) >= 4 &&
              strcmp(header, PAIRING_HEADER) == 0 && port >= 1 && port <= 65535 && is_hash(key, strlen(key));
    free(text);
    if (!ok) return false;
    memset(out, 0, sizeof *out);
    snprintf(out->address, sizeof out->address, "%s", address);
    snprintf(out->name, sizeof out->name, "%s", name);
    out->port = (uint16_t)port;
    return hex_to_bytes(key, out->key, 32);
}

// This 3DS's private key: made once, from the system's random numbers, and kept on the SD card.
// A 3DS has no safe store for secrets, so the file lives outside the notes folder and is never
// synced. Anyone with the SD card could pretend to be this 3DS, but this 3DS can only read.
static bool device_key(uint8_t key[32]) {
    size_t size;
    char* text = read_small(SYNC_ROOT "/device.key", 64, &size);
    if (text && size == HASH_HEX && is_hash(text, size) && hex_to_bytes(text, key, 32)) {
        crypto_wipe(text, size);
        free(text);
        return true;
    }
    free(text);
    char hex[HASH_HEX + 1];
    if (!platform_random(key, 32)) return false;
    bytes_to_hex(key, 32, hex);
    bool ok = write_whole(SYNC_ROOT "/device.key", hex, HASH_HEX);
    crypto_wipe(hex, sizeof hex);
    return ok;
}

static SyncResult from_link(LinkResult result) {
    switch (result) {
        case LINK_OK: return SYNC_OK;
        case LINK_NO_CONNECTION: return SYNC_NO_CONNECTION;
        case LINK_WRONG_DEVICE: return SYNC_WRONG_DEVICE;
        case LINK_NO_RANDOM: return SYNC_NO_RANDOM;
        case LINK_REFUSED: break;
    }
    return SYNC_REFUSED;
}

SyncResult sync_pair(const char* qr_text, size_t length, Pairing* out) {
    uint8_t secret[32], key[32];
    Pairing found;
    if (!sync_parse_qr(qr_text, length, &found, secret)) return SYNC_BAD_CODE;
    if (!device_key(key)) return SYNC_NO_SPACE;
    Link link;
    SyncResult result = from_link(link_open(&link, found.address, found.port, key, secret, found.key));
    crypto_wipe(secret, sizeof secret);
    crypto_wipe(key, sizeof key);
    if (result != SYNC_OK) return result;
    static const uint8_t hello[] = {KIND_READER_PAIR, '3', 'D', 'S'};
    size_t size;
    if (!link_send(&link, hello, sizeof hello) || !link_recv(&link, message, &size)) result = SYNC_REFUSED;
    else if (size < 1 || message[0] != KIND_READER_PAIRED) result = SYNC_REFUSED;
    link_close(&link);
    if (result != SYNC_OK) return result;
    // The computer's name, kept only as printable text.
    size_t n = 0;
    for (size_t i = 1; i < size && n + 1 < sizeof found.name; i++) {
        if (message[i] >= 0x20 && message[i] != 0x7F) found.name[n++] = (char)message[i];
    }
    found.name[n] = '\0';
    // Paired with another computer than before: what was received from the old one is no longer
    // known as "received", so nothing of it is removed by the new one's list.
    Pairing old;
    if (sync_load_pairing(&old) && memcmp(old.key, found.key, 32) != 0) remove(SYNC_ROOT "/received.txt");
    if (!save_pairing(&found)) return SYNC_NO_SPACE;
    *out = found;
    return SYNC_OK;
}

// ---- requests and answers ----

static bool send_blob(Link* link, uint8_t kind, const char* meta) {
    size_t meta_length = strlen(meta);
    if (meta_length > MAX_META) return false;
    uint8_t* head = message;
    head[0] = kind;
    head[1] = (uint8_t)(meta_length >> 8);
    head[2] = (uint8_t)meta_length;
    memcpy(head + 3, meta, meta_length);
    memset(head + 3 + meta_length, 0, 8);  // no body
    return link_send(link, head, 3 + meta_length + 8);
}

typedef struct {
    uint8_t kind;
    char meta[MAX_META + 1];
    uint64_t body;  // bytes still to come in chunks
} Head;

static bool recv_head(Link* link, Head* head) {
    size_t size;
    if (!link_recv(link, message, &size) || size < 1) return false;
    head->kind = message[0];
    head->meta[0] = '\0';
    head->body = 0;
    // A computer that does not know this 3DS answers with this one byte and hangs up.
    if (size == 1 && message[0] == KIND_REFUSED) return true;
    if (size < 3) return false;
    size_t meta_length = (size_t)message[1] << 8 | message[2];
    if (meta_length > MAX_META || size != 3 + meta_length + 8) return false;
    memcpy(head->meta, message + 3, meta_length);
    head->meta[meta_length] = '\0';
    head->body = 0;
    for (int i = 0; i < 8; i++) head->body = head->body << 8 | message[3 + meta_length + i];
    return true;
}

// The next piece of a body: at most what is still announced.
static bool recv_chunk(Link* link, Head* head, const uint8_t** data, size_t* size) {
    size_t got;
    if (!link_recv(link, message, &got) || got < 2 || message[0] != KIND_CHUNK || got - 1 > head->body) return false;
    *data = message + 1;
    *size = got - 1;
    head->body -= *size;
    return true;
}

// A request with a body: the head, then the body in pieces that fit one message.
static bool send_blob_body(Link* link, uint8_t kind, const char* meta, const char* body, size_t length) {
    size_t meta_length = strlen(meta);
    if (meta_length > MAX_META) return false;
    uint8_t* head = message;
    head[0] = kind;
    head[1] = (uint8_t)(meta_length >> 8);
    head[2] = (uint8_t)meta_length;
    memcpy(head + 3, meta, meta_length);
    for (int i = 0; i < 8; i++) head[3 + meta_length + i] = (uint8_t)((uint64_t)length >> (56 - 8 * i));
    if (!link_send(link, head, 3 + meta_length + 8)) return false;
    for (size_t at = 0; at < length;) {
        size_t piece = length - at < NOISE_MAX_PLAIN - 1 ? length - at : NOISE_MAX_PLAIN - 1;
        message[0] = KIND_CHUNK;
        memcpy(message + 1, body + at, piece);
        if (!link_send(link, message, piece + 1)) return false;
        at += piece;
    }
    return true;
}

// Sends the strokes drawn since the last sync, one drawing after another. What the computer takes
// is forgotten here; what it turns down (a page no longer chosen, or a drawing it cannot add to)
// stays, so nothing drawn is lost, and is counted so the screen can say so.
static SyncResult send_ink(Link* link, SyncProgress* progress) {
    static char waiting[16][INK_PATH_MAX];
    size_t count = ink_waiting(waiting, 16);
    bool saw_no = false;
    for (size_t i = 0; i < count; i++) {
        Ink ink;
        if (!ink_load(waiting[i], &ink)) continue;
        size_t length = 0;
        char* body = ink_body(&ink, &length);
        ink_free(&ink);
        if (!body) {
            ink_forget(waiting[i]);
            continue;
        }
        Head head;
        bool sent = send_blob_body(link, KIND_INK, waiting[i], body, length) && recv_head(link, &head);
        free(body);
        if (!sent) return saw_no ? SYNC_BUSY : SYNC_DAMAGED;
        if (head.kind == KIND_REFUSED) return SYNC_REFUSED;
        if (head.kind == KIND_OK) {
            ink_forget(waiting[i]);
            progress->ink_sent++;
        } else {
            // "No" and "changed" both leave the strokes here. A computer that is paused answers no
            // and hangs up, so a request that then fails means "busy", not "damaged".
            progress->ink_kept++;
            if (head.kind == KIND_NO) saw_no = true;
        }
    }
    return SYNC_OK;
}

// ---- the list of files ----

typedef struct {
    char hash[HASH_HEX + 1];
    char* path;
} File;

typedef struct {
    File* files;
    int count;
} FileList;

static void free_list(FileList* list) {
    for (int i = 0; i < list->count; i++) free(list->files[i].path);
    free(list->files);
    list->files = NULL;
    list->count = 0;
}

static bool add_file(FileList* list, const char* hash, const char* path, size_t path_length) {
    if (list->count >= SYNC_MAX_FILES) return false;
    if (list->count % 256 == 0) {
        File* more = realloc(list->files, sizeof(File) * (size_t)(list->count + 256));
        if (!more) return false;
        list->files = more;
    }
    File* f = &list->files[list->count];
    memcpy(f->hash, hash, HASH_HEX);
    f->hash[HASH_HEX] = '\0';
    f->path = malloc(path_length + 1);
    if (!f->path) return false;
    memcpy(f->path, path, path_length);
    f->path[path_length] = '\0';
    list->count++;
    return true;
}

// The computer's list: 8 digits with the manifest's length, then the manifest: its header line,
// then "<hash> <size> <time> <path>" per file. What follows the manifest (left-out names) is not
// needed here. A path that may not be written is left out; anything else malformed is refused.
static bool parse_listing(char* body, size_t size, FileList* list) {
    if (size < 8) return false;
    size_t length = 0;
    for (int i = 0; i < 8; i++) {
        if (body[i] < '0' || body[i] > '9') return false;
        length = length * 10 + (size_t)(body[i] - '0');
    }
    if (length > size - 8) return false;
    char* text = body + 8;
    char* end = text + length;
    char* line = text;
    char* newline = memchr(line, '\n', (size_t)(end - line));
    if (!newline || (size_t)(newline - line) != strlen(MANIFEST_HEADER) || memcmp(line, MANIFEST_HEADER, strlen(MANIFEST_HEADER)) != 0) return false;
    for (line = newline + 1; line < end; line = newline + 1) {
        newline = memchr(line, '\n', (size_t)(end - line));
        if (!newline) return false;
        *newline = '\0';
        char* size_part = strchr(line, ' ');
        if (!size_part || !is_hash(line, (size_t)(size_part - line))) return false;
        char* time_part = strchr(size_part + 1, ' ');
        char* path = time_part ? strchr(time_part + 1, ' ') : NULL;
        if (!path) return false;
        path++;
        if (sync_path_ok(path) && !add_file(list, line, path, strlen(path))) return false;
    }
    return true;
}

static const File* find(const FileList* list, const char* path) {
    for (int i = 0; i < list->count; i++) {
        if (strcmp(list->files[i].path, path) == 0) return &list->files[i];
    }
    return NULL;
}

static void load_received(FileList* list) {
    size_t size;
    char* text = read_small(SYNC_ROOT "/received.txt", SYNC_MAX_LISTING, &size);
    if (!text) return;
    char* line = text;
    char* newline = strchr(line, '\n');
    if (newline && (size_t)(newline - line) == strlen(RECEIVED_HEADER) && memcmp(line, RECEIVED_HEADER, strlen(RECEIVED_HEADER)) == 0) {
        for (line = newline + 1; (newline = strchr(line, '\n')) != NULL; line = newline + 1) {
            *newline = '\0';
            if (strlen(line) > HASH_HEX + 1 && line[HASH_HEX] == ' ' && is_hash(line, HASH_HEX) && sync_path_ok(line + HASH_HEX + 1)) {
                if (!add_file(list, line, line + HASH_HEX + 1, strlen(line + HASH_HEX + 1))) break;
            }
        }
    }
    free(text);
}

static bool save_received(const FileList* list) {
    size_t size = strlen(RECEIVED_HEADER) + 1;
    for (int i = 0; i < list->count; i++) size += HASH_HEX + 2 + strlen(list->files[i].path);
    char* text = malloc(size + 1);
    if (!text) return false;
    size_t at = (size_t)sprintf(text, "%s\n", RECEIVED_HEADER);
    for (int i = 0; i < list->count; i++) at += (size_t)sprintf(text + at, "%s %s\n", list->files[i].hash, list->files[i].path);
    bool ok = write_whole(SYNC_ROOT "/received.txt", text, at);
    free(text);
    return ok;
}

// ---- fetching ----

// Fetches one file into place: the body goes to a temporary file while it is hashed, and only a
// complete file with the hash from the list replaces the old one.
static SyncResult fetch(Link* link, const char* vault, const File* file, bool* missing) {
    *missing = false;
    Head head;
    if (!send_blob(link, KIND_GET, file->path) || !recv_head(link, &head)) return SYNC_DAMAGED;
    if (head.kind == KIND_MISSING && head.body == 0) {
        *missing = true;  // gone or changed since the list: the next sync gets it
        return SYNC_OK;
    }
    if (head.kind != KIND_FILE || !is_hash(head.meta, strlen(head.meta)) || head.body > SYNC_MAX_FILE) return SYNC_DAMAGED;
    char path[SYNC_PATH_MAX], temp[SYNC_PATH_MAX];
    if (snprintf(path, sizeof path, "%s/%s", vault, file->path) >= (int)sizeof path ||
        snprintf(temp, sizeof temp, "%s%s", path, TEMP_SUFFIX) >= (int)sizeof temp) {
        return SYNC_DAMAGED;
    }
    FILE* out = platform_make_parents(path) ? fopen(temp, "wb") : NULL;
    bool written = out != NULL;
    Sha256 s;
    sha256_init(&s);
    while (head.body > 0) {
        const uint8_t* data;
        size_t size;
        if (!recv_chunk(link, &head, &data, &size)) {
            if (out) fclose(out);
            remove(temp);
            return SYNC_DAMAGED;
        }
        sha256_update(&s, data, size);
        if (written && fwrite(data, 1, size, out) != size) written = false;
    }
    if (out && fclose(out) != 0) written = false;
    uint8_t digest[SHA256_LEN];
    char hex[HASH_HEX + 1];
    sha256_final(&s, digest);
    bytes_to_hex(digest, SHA256_LEN, hex);
    // What arrived must be what the list and the answer said, or it is not kept.
    if (strcmp(hex, head.meta) != 0 || strcmp(hex, file->hash) != 0) {
        remove(temp);
        if (strcmp(hex, head.meta) != 0) return SYNC_DAMAGED;
        *missing = true;  // changed on the computer since the list: the next sync gets it
        return SYNC_OK;
    }
    if (!written || !platform_replace(temp, path)) {
        remove(temp);
        return SYNC_NO_SPACE;
    }
    return SYNC_OK;
}

SyncResult sync_run(const Pairing* pairing, const char* vault, SyncShow show, void* user, SyncProgress* progress) {
    memset(progress, 0, sizeof *progress);
    uint8_t key[32];
    if (!device_key(key)) return SYNC_NO_SPACE;
    Link link;
    SyncResult result = from_link(link_open(&link, pairing->address, pairing->port, key, NULL, pairing->key));
    crypto_wipe(key, sizeof key);
    if (result != SYNC_OK) return result;

    // Ink first, so the drawings that come back already hold it.
    result = send_ink(&link, progress);
    if (result != SYNC_OK) {
        link_close(&link);
        return result;
    }

    FileList listed = {0}, received = {0}, kept = {0};
    char* body = NULL;
    Head head;
    if (!send_blob(&link, KIND_LIST, "") || !recv_head(&link, &head)) {
        result = SYNC_DAMAGED;
    } else if (head.kind == KIND_REFUSED) {
        result = SYNC_REFUSED;  // not paired there (any more)
    } else if (head.kind == KIND_NO) {
        result = SYNC_BUSY;
    } else if (head.kind != KIND_LISTING || head.body > SYNC_MAX_LISTING || !(body = malloc((size_t)head.body + 1))) {
        result = SYNC_DAMAGED;
    } else {
        size_t size = (size_t)head.body, at = 0;
        while (head.body > 0 && result == SYNC_OK) {
            const uint8_t* data;
            size_t got;
            if (!recv_chunk(&link, &head, &data, &got)) result = SYNC_DAMAGED;
            else {
                memcpy(body + at, data, got);
                at += got;
            }
        }
        if (result == SYNC_OK && !parse_listing(body, size, &listed)) result = SYNC_DAMAGED;
    }
    free(body);

    if (result == SYNC_OK) {
        load_received(&received);
        progress->total = listed.count;
        for (int i = 0; i < listed.count && result == SYNC_OK; i++) {
            const File* file = &listed.files[i];
            const File* before = find(&received, file->path);
            char path[SYNC_PATH_MAX], now[HASH_HEX + 1];
            bool same = false;
            // Already here as it is on the computer: nothing to fetch.
            if (snprintf(path, sizeof path, "%s/%s", vault, file->path) < (int)sizeof path && before && strcmp(before->hash, file->hash) == 0) {
                same = hash_file(path, now) && strcmp(now, file->hash) == 0;
            }
            bool missing = false;
            if (!same) {
                result = fetch(&link, vault, file, &missing);
                if (result == SYNC_OK && !missing) progress->fetched++;
            }
            if (result == SYNC_OK && !missing && !add_file(&kept, file->hash, file->path, strlen(file->path))) result = SYNC_DAMAGED;
            progress->done++;
            if (show) show(user, progress, file->path);
        }
    }
    if (result == SYNC_OK) {
        // Files received before that are no longer chosen: removed, but only when they are still
        // exactly what was received (anything else was put there by someone, and stays).
        for (int i = 0; i < received.count; i++) {
            const File* old = &received.files[i];
            if (find(&listed, old->path)) continue;
            char path[SYNC_PATH_MAX], now[HASH_HEX + 1];
            if (snprintf(path, sizeof path, "%s/%s", vault, old->path) >= (int)sizeof path) continue;
            if (hash_file(path, now) && strcmp(now, old->hash) == 0 && remove(path) == 0) progress->removed++;
        }
        if (!save_received(&kept)) result = SYNC_NO_SPACE;
        send_blob(&link, KIND_BYE, "");
    }
    free_list(&listed);
    free_list(&received);
    free_list(&kept);
    link_close(&link);
    return result;
}
