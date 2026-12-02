// The Noise handshake and transport, initiator side, following the specification's own steps
// (section 5: CipherState, SymmetricState, HandshakeState). The names below are the
// specification's, so the code can be read next to it.
#include "noise.h"

#include <string.h>

#include "../vendor/monocypher.h"
#include "sha256.h"

static const char NAME_XX[] = "Noise_XX_25519_ChaChaPoly_SHA256";
static const char NAME_XXPSK3[] = "Noise_XXpsk3_25519_ChaChaPoly_SHA256";

// ---- CipherState: ChaCha20-Poly1305 as in RFC 8439 ----

// The nonce is 4 zero bytes and then the counter, little-endian (section 12.3). A fresh
// Monocypher context for each message gives the plain RFC 8439 cipher; reusing one context would
// change the key after every message, which is Monocypher's own design and not what Noise does.
static void nonce_bytes(uint64_t n, uint8_t nonce[12]) {
    memset(nonce, 0, 4);
    for (int i = 0; i < 8; i++) nonce[4 + i] = (uint8_t)(n >> (8 * i));
}

static void cipher_encrypt(NoiseCipher* c, const uint8_t* ad, size_t ad_size, const uint8_t* plain, size_t size,
                           uint8_t* out) {
    uint8_t nonce[12];
    nonce_bytes(c->nonce, nonce);
    crypto_aead_ctx ctx;
    crypto_aead_init_ietf(&ctx, c->key, nonce);
    crypto_aead_write(&ctx, out, out + size, ad, ad_size, plain, size);
    crypto_wipe(&ctx, sizeof ctx);
    c->nonce++;
}

static bool cipher_decrypt(NoiseCipher* c, const uint8_t* ad, size_t ad_size, const uint8_t* message, size_t size,
                           uint8_t* out) {
    if (size < NOISE_TAG_LEN) return false;
    size_t plain = size - NOISE_TAG_LEN;
    uint8_t nonce[12];
    nonce_bytes(c->nonce, nonce);
    crypto_aead_ctx ctx;
    crypto_aead_init_ietf(&ctx, c->key, nonce);
    int bad = crypto_aead_read(&ctx, out, message + plain, ad, ad_size, message, plain);
    crypto_wipe(&ctx, sizeof ctx);
    if (bad) return false;
    c->nonce++;  // only after success, as the specification says
    return true;
}

// ---- SymmetricState ----

// HKDF with HMAC-SHA-256 as Noise uses it (section 4.3): two or three outputs of 32 bytes.
static void hkdf(const uint8_t ck[32], const uint8_t* ikm, size_t ikm_size, uint8_t* out1, uint8_t* out2, uint8_t* out3) {
    uint8_t temp[32], one = 1, two = 2, three = 3;
    hmac_sha256(ck, 32, ikm, ikm_size, NULL, 0, temp);
    hmac_sha256(temp, 32, &one, 1, NULL, 0, out1);
    hmac_sha256(temp, 32, out1, 32, &two, 1, out2);
    if (out3) hmac_sha256(temp, 32, out2, 32, &three, 1, out3);
    crypto_wipe(temp, sizeof temp);
}

static void mix_hash(NoiseHandshake* hs, const uint8_t* data, size_t size) {
    Sha256 s;
    sha256_init(&s);
    sha256_update(&s, hs->h, 32);
    sha256_update(&s, data, size);
    sha256_final(&s, hs->h);
}

static void mix_key(NoiseHandshake* hs, const uint8_t* ikm, size_t size) {
    uint8_t ck[32], k[32];
    hkdf(hs->ck, ikm, size, ck, k, NULL);
    memcpy(hs->ck, ck, 32);
    memcpy(hs->cipher.key, k, 32);
    hs->cipher.nonce = 0;
    hs->cipher.has_key = true;
    crypto_wipe(ck, sizeof ck);
    crypto_wipe(k, sizeof k);
}

static void mix_key_and_hash(NoiseHandshake* hs, const uint8_t* ikm, size_t size) {
    uint8_t ck[32], temp_h[32], k[32];
    hkdf(hs->ck, ikm, size, ck, temp_h, k);
    memcpy(hs->ck, ck, 32);
    mix_hash(hs, temp_h, 32);
    memcpy(hs->cipher.key, k, 32);
    hs->cipher.nonce = 0;
    hs->cipher.has_key = true;
    crypto_wipe(ck, sizeof ck);
    crypto_wipe(k, sizeof k);
}

// With a key: encrypt with the transcript hash as extra data. Without one (only at the very
// start of a handshake without a pre-shared key): the bytes go as they are.
static size_t encrypt_and_hash(NoiseHandshake* hs, const uint8_t* plain, size_t size, uint8_t* out) {
    size_t length = size;
    if (hs->cipher.has_key) {
        cipher_encrypt(&hs->cipher, hs->h, 32, plain, size, out);
        length += NOISE_TAG_LEN;
    } else if (size > 0) {
        memmove(out, plain, size);
    }
    mix_hash(hs, out, length);
    return length;
}

static bool decrypt_and_hash(NoiseHandshake* hs, const uint8_t* message, size_t size, uint8_t* out) {
    if (hs->cipher.has_key) {
        if (!cipher_decrypt(&hs->cipher, hs->h, 32, message, size, out)) return false;
    } else if (size > 0) {
        memcpy(out, message, size);
    }
    mix_hash(hs, message, size);
    return true;
}

static void dh(const uint8_t private_key[32], const uint8_t public_key[32], uint8_t out[32]) {
    crypto_x25519(out, private_key, public_key);
}

// ---- HandshakeState, pattern XX (and XXpsk3), initiator ----
//   -> e
//   <- e, ee, s, es
//   -> s, se           (XXpsk3: -> s, se, psk)

void noise_public_key(const uint8_t private_key[NOISE_KEY_LEN], uint8_t public_key[NOISE_KEY_LEN]) {
    crypto_x25519_public_key(public_key, private_key);
}

void noise_start(NoiseHandshake* hs, const uint8_t s_private[NOISE_KEY_LEN], const uint8_t ephemeral[NOISE_KEY_LEN],
                 const uint8_t* psk) {
    memset(hs, 0, sizeof *hs);
    hs->with_psk = psk != NULL;
    const char* name = hs->with_psk ? NAME_XXPSK3 : NAME_XX;
    size_t length = strlen(name);
    // A name of up to 32 bytes is used as it is, padded with zeros; a longer one is hashed.
    if (length <= 32) memcpy(hs->h, name, length);
    else sha256(name, length, hs->h);
    memcpy(hs->ck, hs->h, 32);
    mix_hash(hs, NULL, 0);  // the prologue, which is empty
    memcpy(hs->s_private, s_private, NOISE_KEY_LEN);
    noise_public_key(s_private, hs->s_public);
    memcpy(hs->e_private, ephemeral, NOISE_KEY_LEN);
    noise_public_key(ephemeral, hs->e_public);
    if (psk) memcpy(hs->psk, psk, NOISE_KEY_LEN);
}

size_t noise_write1(NoiseHandshake* hs, uint8_t out[NOISE_MSG1_MAX]) {
    if (hs->step != 0) return 0;
    memcpy(out, hs->e_public, 32);
    mix_hash(hs, hs->e_public, 32);
    if (hs->with_psk) mix_key(hs, hs->e_public, 32);  // with a pre-shared key, "e" also mixes the key (section 9.2)
    size_t payload = encrypt_and_hash(hs, NULL, 0, out + 32);  // the empty payload: a tag once there is a key
    hs->step = 1;
    return 32 + payload;
}

bool noise_read2(NoiseHandshake* hs, const uint8_t* message, size_t size) {
    if (hs->step != 1 || size != NOISE_MSG2_LEN) return false;
    uint8_t shared[32], empty[1];
    memcpy(hs->re, message, 32);
    mix_hash(hs, hs->re, 32);
    if (hs->with_psk) mix_key(hs, hs->re, 32);
    dh(hs->e_private, hs->re, shared);  // ee
    mix_key(hs, shared, 32);
    bool ok = decrypt_and_hash(hs, message + 32, 48, hs->rs);  // s
    if (ok) {
        dh(hs->e_private, hs->rs, shared);  // es
        mix_key(hs, shared, 32);
        ok = decrypt_and_hash(hs, message + 80, NOISE_TAG_LEN, empty);  // the empty payload
    }
    crypto_wipe(shared, sizeof shared);
    if (!ok) return false;
    hs->step = 2;
    return true;
}

bool noise_write3(NoiseHandshake* hs, uint8_t out[NOISE_MSG3_LEN], NoiseTransport* transport) {
    if (hs->step != 2) return false;
    uint8_t shared[32];
    encrypt_and_hash(hs, hs->s_public, 32, out);  // s
    dh(hs->s_private, hs->re, shared);            // se
    mix_key(hs, shared, 32);
    crypto_wipe(shared, sizeof shared);
    if (hs->with_psk) mix_key_and_hash(hs, hs->psk, NOISE_KEY_LEN);
    encrypt_and_hash(hs, NULL, 0, out + 48);  // the empty payload
    // Split: the first key sends from the initiator, the second receives (section 5.2).
    uint8_t k1[32], k2[32];
    hkdf(hs->ck, NULL, 0, k1, k2, NULL);
    memset(transport, 0, sizeof *transport);
    memcpy(transport->send.key, k1, 32);
    memcpy(transport->receive.key, k2, 32);
    transport->send.has_key = transport->receive.has_key = true;
    memcpy(transport->remote, hs->rs, NOISE_KEY_LEN);
    crypto_wipe(k1, sizeof k1);
    crypto_wipe(k2, sizeof k2);
    hs->step = 3;
    return true;
}

bool noise_encrypt(NoiseTransport* t, const uint8_t* plain, size_t size, uint8_t* out) {
    if (size > NOISE_MAX_PLAIN) return false;
    cipher_encrypt(&t->send, NULL, 0, plain, size, out);
    return true;
}

bool noise_decrypt(NoiseTransport* t, const uint8_t* message, size_t size, uint8_t* out) {
    if (size > NOISE_MAX_PLAIN + NOISE_TAG_LEN) return false;
    return cipher_decrypt(&t->receive, NULL, 0, message, size, out);
}

void noise_wipe_handshake(NoiseHandshake* hs) {
    crypto_wipe(hs, sizeof *hs);
}

void noise_wipe_transport(NoiseTransport* t) {
    crypto_wipe(t, sizeof *t);
}
