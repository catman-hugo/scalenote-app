#include "platform.h"

#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>

#ifdef __3DS__
#include <3ds.h>
#else
#include <sys/random.h>
#include <time.h>
#endif

bool platform_random(void* out, size_t size) {
#ifdef __3DS__
    // psInit is called once at start (main.c).
    return R_SUCCEEDED(PS_GenerateRandomBytes(out, size));
#else
    unsigned char* bytes = out;
    while (size > 0) {
        ssize_t got = getrandom(bytes, size, 0);
        if (got <= 0) return false;
        bytes += got;
        size -= (size_t)got;
    }
    return true;
#endif
}

bool platform_make_parents(const char* path) {
    char folder[1024];
    size_t length = strlen(path);
    if (length >= sizeof folder) return false;
    memcpy(folder, path, length + 1);
    // Each "/" after the first character ends a folder to make; "sdmc:/" itself is not one.
    for (char* p = folder + 1; *p; p++) {
        if (*p != '/' || p[-1] == ':') continue;
        *p = '\0';
        if (mkdir(folder, 0777) != 0 && errno != EEXIST) {
            struct stat info;
            if (stat(folder, &info) != 0 || !S_ISDIR(info.st_mode)) return false;
        }
        *p = '/';
    }
    return true;
}

bool platform_replace(const char* temp, const char* path) {
    if (rename(temp, path) == 0) return true;
    remove(path);
    return rename(temp, path) == 0;
}

uint64_t platform_millis(void) {
#ifdef __3DS__
    return osGetTime();
#else
    struct timespec now;
    clock_gettime(CLOCK_MONOTONIC, &now);
    return (uint64_t)now.tv_sec * 1000 + (uint64_t)now.tv_nsec / 1000000;
#endif
}

void platform_pause(unsigned ms) {
#ifdef __3DS__
    svcSleepThread((s64)ms * 1000000LL);
#else
    struct timespec wait = {.tv_sec = ms / 1000, .tv_nsec = (long)(ms % 1000) * 1000000L};
    nanosleep(&wait, NULL);
#endif
}
