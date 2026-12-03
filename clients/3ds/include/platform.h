// The few things the sync needs from the system, on the 3DS and, for the tests, on a computer.
#ifndef SCALENOTE_PLATFORM_H
#define SCALENOTE_PLATFORM_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Random bytes from the system's own generator (the 3DS's "ps" service). False when it fails:
// then no key may be made.
bool platform_random(void* out, size_t size);

// Makes every folder above `path` (a file's path), like `mkdir -p` of its folder.
bool platform_make_parents(const char* path);

// Puts the finished file `temp` in the place of `path`. On a computer this is one rename. The 3DS
// cannot rename onto a file that exists, so there the old file is removed first; a power cut in
// between leaves the new file under its temporary name, and the next sync fetches it again.
bool platform_replace(const char* temp, const char* path);

// A clock in milliseconds that only moves forward, for time limits.
uint64_t platform_millis(void);

// Waits a little, so a loop that is waiting for the network does not spin.
void platform_pause(unsigned ms);

#endif
