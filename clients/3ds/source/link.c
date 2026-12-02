#include "link.h"

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <poll.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

#include "../vendor/monocypher.h"
#include "platform.h"

// The socket is non-blocking, and every wait goes through poll with a time limit.
static bool wait_for(int socket, short events, int ms) {
    struct pollfd p = {.fd = socket, .events = events, .revents = 0};
    int ready = poll(&p, 1, ms);
    return ready == 1 && (p.revents & events) != 0;
}

static bool send_all(int socket, const uint8_t* data, size_t size) {
    while (size > 0) {
        if (!wait_for(socket, POLLOUT, LINK_WAIT_MS)) return false;
        ssize_t sent = send(socket, data, size, 0);
        if (sent < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) continue;
        if (sent <= 0) return false;
        data += sent;
        size -= (size_t)sent;
    }
    return true;
}

static bool recv_all(int socket, uint8_t* data, size_t size) {
    while (size > 0) {
        if (!wait_for(socket, POLLIN, LINK_WAIT_MS)) return false;
        ssize_t got = recv(socket, data, size, 0);
        if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) continue;
        if (got <= 0) return false;  // 0: the computer closed the connection
        data += got;
        size -= (size_t)got;
    }
    return true;
}

// One frame: a 2-byte length (big-endian) and the bytes, sent in one go (see channel.rs: two
// small writes in a row make the network wait).
static bool send_frame(int socket, const uint8_t* bytes, size_t size, uint8_t* scratch) {
    if (size > 0xFFFF) return false;
    scratch[0] = (uint8_t)(size >> 8);
    scratch[1] = (uint8_t)size;
    memmove(scratch + 2, bytes, size);
    return send_all(socket, scratch, size + 2);
}

static bool recv_frame(int socket, uint8_t* out, size_t limit, size_t* size) {
    uint8_t length[2];
    if (!recv_all(socket, length, 2)) return false;
    *size = (size_t)length[0] << 8 | length[1];
    if (*size > limit) return false;
    return recv_all(socket, out, *size);
}

static int connect_to(const char* host, uint16_t port) {
    struct sockaddr_in address;
    memset(&address, 0, sizeof address);
    address.sin_family = AF_INET;
    address.sin_port = htons(port);
    if (inet_pton(AF_INET, host, &address.sin_addr) != 1) return -1;
    int s = socket(AF_INET, SOCK_STREAM, 0);
    if (s < 0) return -1;
    int flags = fcntl(s, F_GETFL, 0);
    if (flags < 0 || fcntl(s, F_SETFL, flags | O_NONBLOCK) != 0) {
        close(s);
        return -1;
    }
    if (connect(s, (struct sockaddr*)&address, sizeof address) != 0) {
        if (errno != EINPROGRESS && errno != EALREADY) {
            close(s);
            return -1;
        }
        int problem = 0;
        socklen_t length = sizeof problem;
        if (!wait_for(s, POLLOUT, LINK_CONNECT_MS) || getsockopt(s, SOL_SOCKET, SO_ERROR, &problem, &length) != 0 || problem != 0) {
            close(s);
            return -1;
        }
    }
    return s;
}

LinkResult link_open(Link* link, const char* host, uint16_t port, const uint8_t device_key[NOISE_KEY_LEN],
                     const uint8_t* psk, const uint8_t expected[NOISE_KEY_LEN]) {
    memset(link, 0, sizeof *link);
    link->socket = -1;
    uint8_t ephemeral[NOISE_KEY_LEN];
    if (!platform_random(ephemeral, sizeof ephemeral)) return LINK_NO_RANDOM;
    link->socket = connect_to(host, port);
    if (link->socket < 0) {
        crypto_wipe(ephemeral, sizeof ephemeral);
        return LINK_NO_CONNECTION;
    }
    NoiseHandshake hs;
    noise_start(&hs, device_key, ephemeral, psk);
    crypto_wipe(ephemeral, sizeof ephemeral);
    uint8_t message[NOISE_MSG2_LEN];
    size_t length = noise_write1(&hs, message);
    LinkResult result = LINK_REFUSED;
    size_t got = 0;
    if (length == 0 || !send_frame(link->socket, message, length, link->buffer)) {
        result = LINK_NO_CONNECTION;
    } else if (!recv_frame(link->socket, message, sizeof message, &got)) {
        // The computer hangs up at once on a handshake it does not accept (no open QR code).
        result = LINK_REFUSED;
    } else if (noise_read2(&hs, message, got) && noise_write3(&hs, message, &link->transport) &&
               send_frame(link->socket, message, NOISE_MSG3_LEN, link->buffer)) {
        // The key the computer proved must be the one the 3DS knows; otherwise it is not ours.
        result = crypto_verify32(link->transport.remote, expected) == 0 ? LINK_OK : LINK_WRONG_DEVICE;
    }
    noise_wipe_handshake(&hs);
    if (result != LINK_OK) link_close(link);
    return result;
}

bool link_send(Link* link, const uint8_t* data, size_t size) {
    static uint8_t sealed[NOISE_MAX_PLAIN + NOISE_TAG_LEN];
    if (link->socket < 0 || !noise_encrypt(&link->transport, data, size, sealed)) return false;
    return send_frame(link->socket, sealed, size + NOISE_TAG_LEN, link->buffer);
}

bool link_recv(Link* link, uint8_t* out, size_t* size) {
    size_t got;
    if (link->socket < 0 || !recv_frame(link->socket, link->buffer, sizeof link->buffer, &got)) return false;
    if (got < NOISE_TAG_LEN || !noise_decrypt(&link->transport, link->buffer, got, out)) return false;
    *size = got - NOISE_TAG_LEN;
    return true;
}

void link_close(Link* link) {
    if (link->socket >= 0) close(link->socket);
    link->socket = -1;
    noise_wipe_transport(&link->transport);
}
