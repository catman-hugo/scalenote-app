// The update on the 3DS itself (0.8.1): checking in the background, downloading, and putting the
// new app in place. What may be installed is decided in update.c.
#ifndef SCALENOTE_UPDATER_H
#define SCALENOTE_UPDATER_H

#include <stdbool.h>
#include <stddef.h>

#include "update.h"

typedef enum { CHECK_IDLE, CHECK_RUNNING, CHECK_CURRENT, CHECK_NEWER, CHECK_FAILED } CheckState;

typedef enum {
    INSTALL_OK,
    INSTALL_DOWNLOAD,  // the download failed or was stopped
    INSTALL_SIGNATURE, // the file is not signed by the build service: nothing was changed
    INSTALL_WRITE,     // the new app could not be put in place
} InstallResult;

// `program` is argv[0]: for the .3dsx, the file that is replaced.
void updater_start(const char* program);
// Whether this copy can replace itself.
bool updater_possible(void);
// Starts a check in the background; the network must be running.
void updater_check(void);
CheckState updater_state(void);
// The newer release, when the state is CHECK_NEWER.
const Release* updater_release(void);
// Downloads, checks and installs it. `show` is called with the bytes so far; true stops.
InstallResult updater_install(bool (*show)(void* user, size_t done), void* user);
// Stops a running check and frees everything. Before the network is stopped.
void updater_stop(void);

// Whether the app checks by itself when it starts (on unless turned off).
bool updater_auto(void);
void updater_set_auto(bool on);

#endif
