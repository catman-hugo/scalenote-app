#include "fetch.h"

#include <curl/curl.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    uint8_t* data;
    size_t size, room, limit;
    FetchStop stop;
    void* user;
} Download;

static size_t keep(char* part, size_t one, size_t count, void* context) {
    Download* d = context;
    size_t length = one * count;
    if (length > d->limit - d->size) return 0;  // too big: curl stops
    if (d->size + length + 1 > d->room) {
        size_t room = d->room ? d->room * 2 : 64 * 1024;
        while (room < d->size + length + 1) room *= 2;
        uint8_t* data = realloc(d->data, room);
        if (!data) return 0;
        d->data = data;
        d->room = room;
    }
    memcpy(d->data + d->size, part, length);
    d->size += length;
    d->data[d->size] = '\0';
    return length;
}

static int watch(void* context, curl_off_t total, curl_off_t done, curl_off_t up_total, curl_off_t up_done) {
    (void)total;
    (void)up_total;
    (void)up_done;
    Download* d = context;
    return d->stop && d->stop(d->user, (size_t)done) ? 1 : 0;
}

bool fetch(const char* url, size_t limit, const void* roots, size_t roots_size, FetchStop stop, void* user,
           uint8_t** out, size_t* size) {
    CURL* curl = curl_easy_init();
    if (!curl) return false;
    Download d = {.limit = limit, .stop = stop, .user = user};
    struct curl_blob blob = {(void*)roots, roots_size, CURL_BLOB_NOCOPY};
    bool ok = curl_easy_setopt(curl, CURLOPT_URL, url) == CURLE_OK &&
              curl_easy_setopt(curl, CURLOPT_PROTOCOLS_STR, "https") == CURLE_OK &&
              curl_easy_setopt(curl, CURLOPT_REDIR_PROTOCOLS_STR, "https") == CURLE_OK &&
              curl_easy_setopt(curl, CURLOPT_CAINFO_BLOB, &blob) == CURLE_OK;
    curl_easy_setopt(curl, CURLOPT_FOLLOWLOCATION, 1L);
    curl_easy_setopt(curl, CURLOPT_MAXREDIRS, 5L);
    curl_easy_setopt(curl, CURLOPT_USERAGENT, "ScaleNote-3DS");  // GitHub refuses requests without one
    curl_easy_setopt(curl, CURLOPT_FAILONERROR, 1L);
    curl_easy_setopt(curl, CURLOPT_NOSIGNAL, 1L);
    curl_easy_setopt(curl, CURLOPT_CONNECTTIMEOUT, 10L);
    // A connection that goes quiet is given up after 20 seconds.
    curl_easy_setopt(curl, CURLOPT_LOW_SPEED_LIMIT, 100L);
    curl_easy_setopt(curl, CURLOPT_LOW_SPEED_TIME, 20L);
    curl_easy_setopt(curl, CURLOPT_WRITEFUNCTION, keep);
    curl_easy_setopt(curl, CURLOPT_WRITEDATA, &d);
    curl_easy_setopt(curl, CURLOPT_XFERINFOFUNCTION, watch);
    curl_easy_setopt(curl, CURLOPT_XFERINFODATA, &d);
    curl_easy_setopt(curl, CURLOPT_NOPROGRESS, 0L);
    if (ok) ok = curl_easy_perform(curl) == CURLE_OK;
    curl_easy_cleanup(curl);
    if (!ok || !d.data) {
        free(d.data);
        return false;
    }
    *out = d.data;
    *size = d.size;
    return true;
}
