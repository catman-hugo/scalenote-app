// One HTTPS download into memory, with libcurl and Mbed TLS (0.8.1, for updates). The 3DS's own
// web service cannot speak today's TLS, and has no list of trusted authorities that GitHub's
// certificates chain to, so both come with the app.
#ifndef SCALENOTE_FETCH_H
#define SCALENOTE_FETCH_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Called now and then while downloading; true stops it.
typedef bool (*FetchStop)(void* user, size_t done);

// Downloads `url` (https only, redirects too) into a new buffer of at most `limit` bytes, which
// the caller frees. The buffer has a 0 after its last byte. `roots` is the PEM list of trusted
// authorities. False on any problem, with nothing to free.
bool fetch(const char* url, size_t limit, const void* roots, size_t roots_size, FetchStop stop, void* user,
           uint8_t** out, size_t* size);

#endif
