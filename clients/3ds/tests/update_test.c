// The parts of updating that decide what is installed: picking a release and checking the
// signature. tests/update/ holds a file signed by Tauri's own signer with a throwaway key.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "update.h"

int failures = 0;

static char* read_file(const char* path, size_t* size) {
    FILE* file = fopen(path, "rb");
    if (!file) { fprintf(stderr, "cannot open %s\n", path); exit(1); }
    char* data = calloc(1, 65536);
    *size = fread(data, 1, 65535, file);
    fclose(file);
    return data;
}

static bool pick(const char* json, const char* current, const char* kind, Release* out) {
    return update_pick(json, strlen(json), current, kind, out);
}

#define ASSETS(v) "\"assets\":[{\"name\":\"ScaleNote_" v "_3ds.cia\"},{\"name\":\"latest.json\"}]"

static void releases(void) {
    Release r;
    const char* list =
        "[{\"tag_name\":\"v0.9.0\",\"draft\":true,\"body\":\"x\"," ASSETS("0.9.0") "},"
        "{\"tag_name\":\"v0.8.3\",\"draft\":false,\"body\":\"x\",\"assets\":[{\"name\":\"ScaleNote_0.8.3_3ds.cia\"}]},"
        "{\"tag_name\":\"v0.8.2\",\"draft\":false,\"body\":\"# Long\\r\\ntext\\r\\n<!-- In the app: short.\\r\\n- **Faster** sync.\\r\\n- Android: not here.\\r\\n- Linux and Windows: nor here.\\r\\n-->\"," ASSETS("0.8.2") "},"
        "{\"tag_name\":\"v0.8.10\",\"draft\":false,\"body\":\"## New\\n- Ten.\"," ASSETS("0.8.10") "}]";
    CHECK(pick(list, "0.8.1", "cia", &r));
    CHECK(strcmp(r.version, "0.8.10") == 0);  // by number, not by order or letters; no draft
    CHECK(strcmp(r.notes, "New\n- Ten.\n") == 0);
    CHECK(pick(list, "0.8.10", "cia", &r) && r.version[0] == '\0');
    CHECK(pick(list, "0.8.1", "3dsx", &r) && r.version[0] == '\0');  // no .3dsx there
    CHECK(pick(list, "dev", "cia", &r) && r.version[0] == '\0');
    const char* one = "[{\"tag_name\":\"v0.8.2\",\"body\":\"# Long\\n<!-- In the app: short.\\r\\n- **Faster** sync.\\r\\n- Android: not here.\\r\\n- Linux and Windows: nor here.\\r\\n-->\"," ASSETS("0.8.2") "}]";
    CHECK(pick(one, "0.8.1", "cia", &r) && strcmp(r.notes, "- Faster sync.\n") == 0);
    CHECK(!pick("{\"message\":\"rate limit\"}", "0.8.1", "cia", &r));
    CHECK(!pick("[{\"tag_name\":", "0.8.1", "cia", &r));
    CHECK(!pick("", "0.8.1", "cia", &r));
    CHECK(pick("[1,\"a\",{},{\"tag_name\":\"v9.9.9/../x\"}]", "0.8.1", "cia", &r) && r.version[0] == '\0');
}

static void signatures(void) {
    size_t size, signature_size, key_size, config_size;
    char* data = read_file(DATA "/signed.bin", &size);
    char* signature = read_file(DATA "/signed.minisig", &signature_size);
    char* key = read_file(DATA "/test-key.pub", &key_size);
    key[strcspn(key, "\r\n")] = '\0';
    const char* name = "ScaleNote_0.8.1_3ds.cia";
    uint8_t* bytes = (uint8_t*)data;
    CHECK(update_verify(bytes, size, signature, signature_size, key, name));
    CHECK(!update_verify(bytes, size, signature, signature_size, key, "ScaleNote_0.8.2_3ds.cia"));
    CHECK(!update_verify(bytes, size - 1, signature, signature_size, key, name));
    CHECK(!update_verify(bytes, size, signature, signature_size, UPDATE_PUBLIC_KEY, name));  // another key
    data[0] ^= 1;
    CHECK(!update_verify(bytes, size, signature, signature_size, key, name));
    data[0] ^= 1;
    CHECK(!update_verify(bytes, size, signature, 100, key, name));
    CHECK(!update_verify(bytes, size, "", 0, key, name));
    CHECK(!update_verify(bytes, size, "not base64 !", 12, key, name));
    // Any one changed character of the signature file must be refused, or leave it meaning the same.
    for (size_t i = 120; i + 4 < signature_size; i += 7) {
        char was = signature[i];
        signature[i] = was == 'A' ? 'B' : 'A';
        update_verify(bytes, size, signature, signature_size, key, name);  // no read out of bounds
        signature[i] = was;
    }
    // The signature as latest.json holds it checks the same file.
    char manifest[4096], copied[UPDATE_SIGNATURE_LIMIT];
    int n = snprintf(manifest, sizeof manifest, "{\"version\":\"0.8.1\",\"platforms\":{\"3ds-cia\":{\"signature\":\"%.*s\",\"url\":\"https://example.local/x.cia\"}}}",
                     (int)strcspn(signature, "\r\n"), signature);
    CHECK(update_signature(manifest, (size_t)n, "cia", copied, sizeof copied));
    CHECK(update_verify(bytes, size, copied, strlen(copied), key, name));
    CHECK(!update_signature(manifest, (size_t)n, "3dsx", copied, sizeof copied));  // none for this kind
    CHECK(!update_signature(manifest, (size_t)n - 10, "cia", copied, sizeof copied));
    const char* wrong = "{\"platforms\":{\"3ds-cia\":{\"signature\":5}}}";
    CHECK(!update_signature(wrong, strlen(wrong), "cia", copied, sizeof copied));
    CHECK(!update_signature("[]", 2, "cia", copied, sizeof copied));
    CHECK(!update_signature("", 0, "cia", copied, sizeof copied));
    // The key built into the app is the computer app's own.
    char* config = read_file(CONFIG, &config_size);
    char* at = strstr(config, "\"pubkey\": \"");
    CHECK(at != NULL);
    char command[600], line[100] = "";
    snprintf(command, sizeof command, "printf %%s '%.*s' | base64 -d | tail -n 1", (int)strcspn(at + 11, "\""), at + 11);
    FILE* out = popen(command, "r");
    CHECK(out && fgets(line, sizeof line, out));
    pclose(out);
    line[strcspn(line, "\r\n")] = '\0';
    CHECK(strcmp(line, UPDATE_PUBLIC_KEY) == 0);
    free(config);
    free(data);
    free(signature);
    free(key);
}

int main(void) {
    releases();
    signatures();
    if (!failures) puts("update: all passed");
    return failures != 0;
}
