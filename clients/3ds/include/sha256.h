// SHA-256 and HMAC-SHA-256 (FIPS 180-4, RFC 2104), for the Noise connection (noise.h).
// Monocypher has no SHA-256, and the laptop's Noise recipe uses it, so it is written here and
// checked against the standard's test vectors and against the laptop (tests/noise_test.c).
#ifndef SCALENOTE_SHA256_H
#define SCALENOTE_SHA256_H

#include <stddef.h>
#include <stdint.h>

#define SHA256_LEN 32

typedef struct {
    uint32_t state[8];
    uint64_t length;  // bytes hashed so far
    uint8_t block[64];
    size_t used;      // bytes waiting in block
} Sha256;

void sha256_init(Sha256* s);
void sha256_update(Sha256* s, const void* data, size_t size);
void sha256_final(Sha256* s, uint8_t out[SHA256_LEN]);
void sha256(const void* data, size_t size, uint8_t out[SHA256_LEN]);

// HMAC-SHA-256 over two pieces of data, one after the other (b may be empty).
void hmac_sha256(const uint8_t* key, size_t key_size, const void* a, size_t a_size, const void* b, size_t b_size,
                 uint8_t out[SHA256_LEN]);

#endif
