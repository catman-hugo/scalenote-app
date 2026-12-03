#include "updater.h"

#include <3ds.h>
#include <curl/curl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include "cacert_bin.h"  // data/cacert.bin: the trusted authorities
#include "fetch.h"
#include "platform.h"
#include "text.h"
#include "version.h"
#include "vault.h"

// Next to the notes folder, not in it. The file being there means "do not check by yourself".
#define AUTO_OFF "sdmc:/3ds/ScaleNote/update-check-off"
#define THREAD_STACK (64 * 1024)  // Mbed TLS needs far more than a thread's usual stack

static char program_path[VAULT_MAX_PATH];
static Release release;
static volatile CheckState state = CHECK_IDLE;
static volatile bool stopping;
static Thread thread;

static const char* kind(void) {
    return envIsHomebrew() ? "3dsx" : "cia";
}

void updater_start(const char* program) {
    text_copy(program_path, sizeof program_path, program ? program : "");
    // Mbed TLS takes its random numbers from the system's ssl service.
    sslcInit(0);
    curl_global_init(CURL_GLOBAL_DEFAULT);
}

bool updater_possible(void) {
    // A .3dsx sent over the network has no file on the SD card to replace.
    return !envIsHomebrew() || (strncmp(program_path, "sdmc:/", 6) == 0 && text_ends_with(program_path, ".3dsx"));
}

static bool stop_check(void* user, size_t done) {
    (void)user;
    (void)done;
    return stopping;
}

static void check(void* arg) {
    (void)arg;
    uint8_t* list = NULL;
    size_t size = 0;
    CheckState result = CHECK_FAILED;
    if (fetch(UPDATE_RELEASES_URL, UPDATE_LIST_LIMIT, cacert_bin, cacert_bin_size, stop_check, NULL, &list, &size) &&
        update_pick((const char*)list, size, SCALENOTE_VERSION, kind(), &release)) {
        result = release.version[0] ? CHECK_NEWER : CHECK_CURRENT;
    }
    free(list);
    __dmb();  // the release is written before the state says it is there
    state = result;
}

static void join(void) {
    if (!thread) return;
    threadJoin(thread, U64_MAX);
    threadFree(thread);
    thread = NULL;
}

void updater_check(void) {
    if (state == CHECK_RUNNING) return;
    join();
    state = CHECK_RUNNING;
    s32 priority = 0x30;
    svcGetThreadPriority(&priority, CUR_THREAD_HANDLE);
    // A little below the main thread, which sleeps between frames.
    thread = threadCreate(check, NULL, THREAD_STACK, priority + 1, -2, false);
    if (!thread) state = CHECK_FAILED;
}

CheckState updater_state(void) {
    return state;
}

const Release* updater_release(void) {
    return &release;
}

static bool install_cia(const uint8_t* data, size_t size) {
    if (R_FAILED(amInit())) return false;
    Handle cia = 0;
    bool ok = R_SUCCEEDED(AM_StartCiaInstall(MEDIATYPE_SD, &cia));
    if (ok) {
        u32 written = 0;
        ok = R_SUCCEEDED(FSFILE_Write(cia, &written, 0, data, size, FS_WRITE_FLUSH)) && written == size;
        if (ok) ok = R_SUCCEEDED(AM_FinishCiaInstall(cia));
        else AM_CancelCIAInstall(cia);
    }
    amExit();
    return ok;
}

// Writes the new .3dsx next to the old one, then swaps them. The old one is only removed once
// the new one is in its place.
static bool install_3dsx(const uint8_t* data, size_t size) {
    char fresh[VAULT_MAX_PATH + 8], old[VAULT_MAX_PATH + 8];
    snprintf(fresh, sizeof fresh, "%s.new", program_path);
    snprintf(old, sizeof old, "%s.old", program_path);
    FILE* file = fopen(fresh, "wb");
    if (!file) return false;
    bool ok = fwrite(data, 1, size, file) == size;
    ok = fclose(file) == 0 && ok;
    if (ok) {
        remove(old);
        ok = rename(program_path, old) == 0;
        if (ok && rename(fresh, program_path) != 0) {
            rename(old, program_path);
            ok = false;
        }
    }
    remove(ok ? old : fresh);
    return ok;
}

InstallResult updater_install(bool (*show)(void* user, size_t done), void* user) {
    if (state != CHECK_NEWER || !updater_possible()) return INSTALL_DOWNLOAD;
    char name[64], url[256];
    if (!update_file_name(name, sizeof name, release.version, kind())) return INSTALL_DOWNLOAD;
    uint8_t *manifest = NULL, *file = NULL;
    size_t manifest_size = 0, size = 0;
    char signature[UPDATE_SIGNATURE_LIMIT];
    // The address is built here from the version; none is taken from what GitHub sent.
    snprintf(url, sizeof url, "%s/v%s/%s", UPDATE_DOWNLOAD_URL, release.version, UPDATE_MANIFEST_NAME);
    InstallResult result = INSTALL_DOWNLOAD;
    if (fetch(url, UPDATE_MANIFEST_LIMIT, cacert_bin, cacert_bin_size, show, user, &manifest, &manifest_size) &&
        update_signature((const char*)manifest, manifest_size, kind(), signature, sizeof signature)) {
        snprintf(url, sizeof url, "%s/v%s/%s", UPDATE_DOWNLOAD_URL, release.version, name);
        if (fetch(url, UPDATE_FILE_LIMIT, cacert_bin, cacert_bin_size, show, user, &file, &size)) {
            if (!update_verify(file, size, signature, strlen(signature), UPDATE_PUBLIC_KEY, name)) {
                result = INSTALL_SIGNATURE;
            } else {
                bool ok = envIsHomebrew() ? install_3dsx(file, size) : install_cia(file, size);
                result = ok ? INSTALL_OK : INSTALL_WRITE;
            }
        }
    }
    free(manifest);
    free(file);
    return result;
}

void updater_stop(void) {
    stopping = true;
    join();
    curl_global_cleanup();
    sslcExit();
}

bool updater_auto(void) {
    return access(AUTO_OFF, F_OK) != 0;
}

void updater_set_auto(bool on) {
    if (on) {
        remove(AUTO_OFF);
        return;
    }
    if (!platform_make_parents(AUTO_OFF)) return;
    FILE* file = fopen(AUTO_OFF, "wb");
    if (file) fclose(file);
}
