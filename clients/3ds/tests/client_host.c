// The 3DS app's sync, built for a computer, so the computer's own tests can run it against a real
// sync service (src-tauri/core/src/sync/tests_reader.rs). The same files as on the 3DS; only the
// screen is missing. SYNC_ROOT is set when it is built.
//   client_host pair "<QR code text>"   prints: <result> <computer name>
//   client_host sync <notes folder>     prints: <result> <listed> <fetched> <removed>
//   client_host draw <drawing path>     keeps one pen stroke waiting for that drawing; prints: ok
//   client_host inksync <notes folder>  syncs and prints: <result> <ink sent> <ink kept>
#include <stdio.h>
#include <string.h>

#include "ink.h"
#include "sync.h"

int main(int argc, char** argv) {
    if (argc == 3 && strcmp(argv[1], "pair") == 0) {
        Pairing p;
        memset(&p, 0, sizeof p);
        SyncResult r = sync_pair(argv[2], strlen(argv[2]), &p);
        printf("%d %s\n", (int)r, p.name);
        return 0;
    }
    if (argc == 3 && strcmp(argv[1], "sync") == 0) {
        Pairing p;
        if (!sync_load_pairing(&p)) {
            printf("%d 0 0 0\n", (int)SYNC_NOT_PAIRED);
            return 0;
        }
        SyncProgress progress;
        SyncResult r = sync_run(&p, argv[2], NULL, NULL, &progress);
        printf("%d %d %d %d\n", (int)r, progress.total, progress.fetched, progress.removed);
        return 0;
    }
    if (argc == 3 && strcmp(argv[1], "draw") == 0) {
        Ink ink;
        Point line[2] = {{1, 2, 0.5f}, {30, 40, 0.5f}};
        bool ok = ink_load(argv[2], &ink) && ink_add(&ink, ITEM_PEN, 8, 4, line, 2) && ink_save(argv[2], &ink);
        ink_free(&ink);
        printf("%s\n", ok ? "ok" : "failed");
        return 0;
    }
    if (argc == 3 && strcmp(argv[1], "inksync") == 0) {
        Pairing p;
        if (!sync_load_pairing(&p)) {
            printf("%d 0 0\n", (int)SYNC_NOT_PAIRED);
            return 0;
        }
        SyncProgress progress;
        SyncResult r = sync_run(&p, argv[2], NULL, NULL, &progress);
        printf("%d %d %d\n", (int)r, progress.ink_sent, progress.ink_kept);
        return 0;
    }
    fprintf(stderr, "usage: client_host pair <code> | sync <folder>\n");
    return 2;
}
