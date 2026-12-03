// The parts of the sync that need no computer: reading the QR code's text and deciding which
// paths from the computer may be written. The whole exchange with a real computer is tested from
// the computer's side (src-tauri/core/src/sync/tests_reader.rs, which runs tests/client_host.c).
#include <string.h>

#include "check.h"
#include "link.h"
#include "platform.h"
#include "sync.h"

int failures = 0;

static const char* KEY = "ab00000000000000000000000000000000000000000000000000000000000000";
static const char* SECRET = "cd000000000000000000000000000000000000000000000000000000000000ff";

static bool parse(const char* text, Pairing* p, uint8_t secret[32]) {
    return sync_parse_qr(text, strlen(text), p, secret);
}

// Nothing listens on port 1: the connection must fail at once, not wait out the time limit.
static void a_closed_port_fails_at_once(void) {
    static Link link;
    uint8_t key[NOISE_KEY_LEN] = {1};
    uint64_t start = platform_millis();
    CHECK(link_open(&link, "127.0.0.1", 1, key, NULL, key) == LINK_NO_CONNECTION);
    CHECK(platform_millis() - start < LINK_CONNECT_MS / 2);
}

int main(void) {
    a_closed_port_fails_at_once();
    Pairing p;
    uint8_t secret[32];
    char text[300];
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:47821 %s %s", KEY, SECRET);
    CHECK(parse(text, &p, secret));
    CHECK(strcmp(p.address, "192.168.1.20") == 0 && p.port == 47821);
    CHECK(p.key[0] == 0xab && p.key[31] == 0 && secret[0] == 0xcd && secret[31] == 0xff);
    // Anything else is not a pairing code.
    const char* bad[] = {
        "", "SN3DS1", "SN3DS2 192.168.1.20:47821 x y", "hello world",
        "SN3DS1 192.168.1.20 " /* no port */,
        "SN3DS1 example.local:47821 ab cd",
    };
    for (size_t i = 0; i < sizeof bad / sizeof *bad; i++) CHECK(!parse(bad[i], &p, secret));
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:0 %s %s", KEY, SECRET);
    CHECK(!parse(text, &p, secret));
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:70000 %s %s", KEY, SECRET);
    CHECK(!parse(text, &p, secret));
    snprintf(text, sizeof text, "SN3DS1 example.local:47821 %s %s", KEY, SECRET);
    CHECK(!parse(text, &p, secret));
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:47821 %s %s extra", KEY, SECRET);
    CHECK(!parse(text, &p, secret));
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:47821 %.63s %s", KEY, SECRET);
    CHECK(!parse(text, &p, secret));
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:47821 %sAB", KEY);
    CHECK(!parse(text, &p, secret));
    // A zero byte inside the scanned text.
    snprintf(text, sizeof text, "SN3DS1 192.168.1.20:47821 %s %s", KEY, SECRET);
    text[10] = '\0';
    CHECK(!sync_parse_qr(text, strlen(text + 11) + 11, &p, secret));

    // Paths from the computer.
    CHECK(sync_path_ok("Year 1/Biology.md"));
    CHECK(sync_path_ok("attachments/cell.png"));
    CHECK(sync_path_ok(".scalenote/folder-icons.json"));
    const char* refused[] = {
        "", "/etc/passwd", "../outside.md", "Year 1/../../x.md", "a//b.md", ".scalenote/offline.txt",
        ".hidden.md", "Year 1/.git/config", "Notes.md.sn-sync", "a\\b.md", "c:x.md", "Year 1/",
    };
    for (size_t i = 0; i < sizeof refused / sizeof *refused; i++) {
        if (sync_path_ok(refused[i])) printf("allowed: %s\n", refused[i]);
        CHECK(!sync_path_ok(refused[i]));
    }
    printf("sync: %s\n", failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
