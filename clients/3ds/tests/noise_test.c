// The 3DS's SHA-256, HMAC and Noise against the standards' test vectors and against a handshake
// recorded by snow, the Noise library the laptop uses (tests/noise-vectors.txt, written by
// src-tauri/core/src/sync/tests_noise3ds.rs with the same fixed test keys as below).
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "noise.h"
#include "sha256.h"

int failures = 0;

static void hex_to(const char* hex, uint8_t* out, size_t* size) {
    size_t n = strlen(hex) / 2;
    for (size_t i = 0; i < n; i++) {
        unsigned v;
        sscanf(hex + 2 * i, "%2x", &v);
        out[i] = (uint8_t)v;
    }
    *size = n;
}

static bool same_hex(const uint8_t* bytes, size_t size, const char* hex) {
    uint8_t want[64];
    size_t n;
    hex_to(hex, want, &n);
    return n == size && memcmp(bytes, want, n) == 0;
}

// One line of the vectors file, by its name, as bytes.
static bool vector(const char* name, uint8_t* out, size_t* size) {
    FILE* file = fopen(NOISE_VECTORS, "r");
    if (!file) return false;
    static char line[4096];
    bool found = false;
    while (!found && fgets(line, sizeof line, file)) {
        size_t length = strlen(name);
        if (strncmp(line, name, length) == 0 && line[length] == ' ') {
            line[strcspn(line, "\n")] = 0;
            hex_to(line + length + 1, out, size);
            found = true;
        }
    }
    fclose(file);
    return found;
}

static void key(uint8_t byte, uint8_t out[32]) {
    for (int i = 0; i < 32; i++) out[i] = (uint8_t)(byte + i);
}

static void standards(void) {
    uint8_t out[32];
    // FIPS 180-4 examples (NIST's "SHA256.pdf").
    sha256("abc", 3, out);
    CHECK(same_hex(out, 32, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
    sha256("", 0, out);
    CHECK(same_hex(out, 32, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    const char* two_blocks = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
    sha256(two_blocks, strlen(two_blocks), out);
    CHECK(same_hex(out, 32, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"));
    // A million "a", in uneven pieces, to test the block handling.
    Sha256 s;
    sha256_init(&s);
    char as[997];
    memset(as, 'a', sizeof as);
    size_t left = 1000000;
    while (left) {
        size_t take = left < sizeof as ? left : sizeof as;
        sha256_update(&s, as, take);
        left -= take;
    }
    sha256_final(&s, out);
    CHECK(same_hex(out, 32, "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"));
    // RFC 4231, test cases 1 and 2.
    uint8_t k1[20];
    memset(k1, 0x0b, sizeof k1);
    hmac_sha256(k1, sizeof k1, "Hi There", 8, NULL, 0, out);
    CHECK(same_hex(out, 32, "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"));
    hmac_sha256((const uint8_t*)"Jefe", 4, "what do ya want ", 16, "for nothing?", 12, out);
    CHECK(same_hex(out, 32, "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"));
    // Test case 6: a key longer than a block is hashed first.
    uint8_t long_key[131];
    memset(long_key, 0xaa, sizeof long_key);
    const char* text = "Test Using Larger Than Block-Size Key - Hash Key First";
    hmac_sha256(long_key, sizeof long_key, text, strlen(text), NULL, 0, out);
    CHECK(same_hex(out, 32, "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54"));
}

static void handshake(const char* label, bool with_psk) {
    char name[32];
    uint8_t want[1024], got[1024], plain[1024];
    size_t size;
    uint8_t s[32], e[32], psk[32], laptop[32], laptop_public[32];
    key(0x10, s);
    key(0x20, e);
    key(0x50, psk);
    key(0x30, laptop);
    noise_public_key(laptop, laptop_public);
    NoiseHandshake hs;
    NoiseTransport t;
    noise_start(&hs, s, e, with_psk ? psk : NULL);

    snprintf(name, sizeof name, "%s.msg1", label);
    CHECK(vector(name, want, &size));
    size_t length = noise_write1(&hs, got);
    CHECK(length == size && memcmp(got, want, size) == 0);
    CHECK(noise_write1(&hs, got) == 0);  // out of order

    snprintf(name, sizeof name, "%s.msg2", label);
    CHECK(vector(name, want, &size));
    // A changed message 2 is refused, and the handshake cannot go on from a refused one.
    NoiseHandshake copy = hs;
    want[50] ^= 1;
    CHECK(!noise_read2(&copy, want, size));
    want[50] ^= 1;
    CHECK(!noise_read2(&hs, want, size - 1));
    CHECK(noise_read2(&hs, want, size));

    snprintf(name, sizeof name, "%s.msg3", label);
    CHECK(vector(name, want, &size));
    CHECK(noise_write3(&hs, got, &t));
    CHECK(size == NOISE_MSG3_LEN && memcmp(got, want, size) == 0);
    CHECK(memcmp(t.remote, laptop_public, 32) == 0);

    const char* sent[2] = {"hello from the 3ds", ""};
    for (int i = 0; i < 2; i++) {
        snprintf(name, sizeof name, "%s.send%d", label, i);
        CHECK(vector(name, want, &size));
        CHECK(noise_encrypt(&t, (const uint8_t*)sent[i], strlen(sent[i]), got));
        CHECK(size == strlen(sent[i]) + 16 && memcmp(got, want, size) == 0);
    }
    snprintf(name, sizeof name, "%s.recv0", label);
    CHECK(vector(name, want, &size));
    want[3] ^= 0x80;
    CHECK(!noise_decrypt(&t, want, size, plain));  // a changed message is refused...
    want[3] ^= 0x80;
    CHECK(noise_decrypt(&t, want, size, plain));   // ...and the next good one still reads
    CHECK(memcmp(plain, "hello from the laptop", 21) == 0);
    snprintf(name, sizeof name, "%s.recv1", label);
    CHECK(vector(name, want, &size));
    CHECK(noise_decrypt(&t, want, size, plain) && size == 316);
    bool sevens = true;
    for (int i = 0; i < 300; i++) sevens = sevens && plain[i] == 7;
    CHECK(sevens);
    CHECK(!noise_decrypt(&t, want, 10, plain));  // shorter than a tag
    noise_wipe_transport(&t);
    noise_wipe_handshake(&hs);
}

static void wrong_psk(void) {
    // A device with another secret (it did not scan the code) gets through message 2, because the
    // secret is mixed in only at the end (that is what "psk3" means), but its message 3 ends with
    // another tag, so the laptop refuses it there (checked on the laptop's side by snow).
    uint8_t s[32], e[32], other[32], want[1024], got[64], third[NOISE_MSG3_LEN];
    NoiseTransport t;
    size_t size;
    key(0x10, s);
    key(0x20, e);
    key(0x51, other);
    NoiseHandshake hs;
    noise_start(&hs, s, e, other);
    CHECK(noise_write1(&hs, got) == 48);
    CHECK(vector("psk.msg2", want, &size));
    CHECK(noise_read2(&hs, want, size));
    CHECK(noise_write3(&hs, third, &t));
    CHECK(vector("psk.msg3", want, &size));
    CHECK(memcmp(third, want, 48) == 0 && memcmp(third + 48, want + 48, 16) != 0);
    CHECK(vector("psk.msg2", want, &size));
    // And a pairing message cannot be read by a normal connection.
    noise_start(&hs, s, e, NULL);
    CHECK(noise_write1(&hs, got) == 32);
    CHECK(!noise_read2(&hs, want, size));
}

int main(void) {
    standards();
    handshake("xx", false);
    handshake("psk", true);
    wrong_psk();
    printf("noise: %s\n", failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
