// The encrypted connection to the laptop: the Noise protocol (noiseprotocol.org, revision 34),
// the same recipe the laptop uses, "Noise_XX_25519_ChaChaPoly_SHA256" (sync/channel.rs). Pairing
// by QR code uses "Noise_XXpsk3_25519_ChaChaPoly_SHA256": the code's one-time secret is mixed in
// at the end, so only a device that scanned the code can finish the handshake.
//
// The 3DS always starts the connection (it is the initiator), so only that side is written. The
// handshake carries no payload, like the laptop's. Keys come from Monocypher (X25519) and the
// cipher is ChaCha20-Poly1305 as in RFC 8439. tests/noise_test.c checks every byte against a
// handshake recorded by the laptop's own library.
#ifndef SCALENOTE_NOISE_H
#define SCALENOTE_NOISE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define NOISE_KEY_LEN 32
#define NOISE_TAG_LEN 16
#define NOISE_MSG1_MAX 48               // e, and with a pre-shared key the empty payload's tag
#define NOISE_MSG2_LEN (32 + 48 + 16)   // e, encrypted s, empty payload's tag
#define NOISE_MSG3_LEN (48 + 16)        // encrypted s, empty payload's tag
#define NOISE_MAX_PLAIN 60000           // the most plain bytes in one message (channel.rs)

typedef struct {
    uint8_t key[NOISE_KEY_LEN];
    uint64_t nonce;
    bool has_key;
} NoiseCipher;

typedef struct {
    NoiseCipher cipher;
    uint8_t ck[32];
    uint8_t h[32];
    uint8_t s_private[NOISE_KEY_LEN], s_public[NOISE_KEY_LEN];
    uint8_t e_private[NOISE_KEY_LEN], e_public[NOISE_KEY_LEN];
    uint8_t re[NOISE_KEY_LEN], rs[NOISE_KEY_LEN];
    uint8_t psk[NOISE_KEY_LEN];
    bool with_psk;
    int step;  // 0: write message 1, 1: read message 2, 2: write message 3, 3: done
} NoiseHandshake;

typedef struct {
    NoiseCipher send, receive;
    uint8_t remote[NOISE_KEY_LEN];  // the laptop's public key, proven by the handshake
} NoiseTransport;

// The public key for a private key (X25519).
void noise_public_key(const uint8_t private_key[NOISE_KEY_LEN], uint8_t public_key[NOISE_KEY_LEN]);

// Starts a handshake. `ephemeral` is a fresh random private key for this connection only.
// `psk` is the pairing secret, or NULL for a normal connection.
void noise_start(NoiseHandshake* hs, const uint8_t s_private[NOISE_KEY_LEN], const uint8_t ephemeral[NOISE_KEY_LEN],
                 const uint8_t* psk);

// The three messages, in order. Each fails when it is called out of order or the laptop's
// message is wrong; then the connection must be closed. noise_write1 returns the message's
// length (32, or 48 with a pre-shared key), 0 on failure.
size_t noise_write1(NoiseHandshake* hs, uint8_t out[NOISE_MSG1_MAX]);
bool noise_read2(NoiseHandshake* hs, const uint8_t* message, size_t size);
bool noise_write3(NoiseHandshake* hs, uint8_t out[NOISE_MSG3_LEN], NoiseTransport* transport);

// Encrypts `size` plain bytes into out (size + 16 bytes). False when the message is too long.
bool noise_encrypt(NoiseTransport* t, const uint8_t* plain, size_t size, uint8_t* out);
// Decrypts `size` bytes into out (size - 16 bytes). False when the message was changed or is too
// short: then nothing in it may be used.
bool noise_decrypt(NoiseTransport* t, const uint8_t* message, size_t size, uint8_t* out);

// Wipes keys from memory.
void noise_wipe_handshake(NoiseHandshake* hs);
void noise_wipe_transport(NoiseTransport* t);

#endif
