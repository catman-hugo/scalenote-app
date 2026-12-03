// The connection to the computer: TCP, then the Noise handshake (noise.h), then encrypted
// messages, each sent as a 2-byte length and that many bytes, exactly as the computer's
// sync/channel.rs does. Every wait has a time limit, so a computer that goes away never
// leaves the 3DS stuck.
#ifndef SCALENOTE_LINK_H
#define SCALENOTE_LINK_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "noise.h"

#define LINK_CONNECT_MS 6000
#define LINK_WAIT_MS 20000

typedef struct {
    int socket;
    NoiseTransport transport;
    uint8_t buffer[2 + NOISE_MAX_PLAIN + NOISE_TAG_LEN];  // a frame: its length, then the sealed bytes
} Link;

typedef enum {
    LINK_OK,
    LINK_NO_CONNECTION,  // the computer could not be reached
    LINK_REFUSED,        // the handshake failed: not paired, or a wrong or old QR code
    LINK_WRONG_DEVICE,   // another device answered at that address
    LINK_NO_RANDOM,
} LinkResult;

// Connects to `host:port` (an IPv4 address) and runs the handshake with this 3DS's key.
// `psk` is the QR code's secret for pairing, or NULL. The computer must prove it holds
// `expected` (the key from the QR code or from the pairing).
LinkResult link_open(Link* link, const char* host, uint16_t port, const uint8_t device_key[NOISE_KEY_LEN],
                     const uint8_t* psk, const uint8_t expected[NOISE_KEY_LEN]);
bool link_send(Link* link, const uint8_t* data, size_t size);
// Receives one message into `out` (at most NOISE_MAX_PLAIN bytes); its length goes in `size`.
bool link_recv(Link* link, uint8_t* out, size_t* size);
void link_close(Link* link);

#endif
