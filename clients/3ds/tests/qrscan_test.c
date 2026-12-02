// The QR scanner on a camera-like picture (tests/qr-sample.pgm): a pairing code with fake keys,
// turned a little, blurred and noisy, 400x240 like the 3DS camera, at about 3.6 pixels per
// square. It goes through the same RGB565 step as a camera picture.
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "qrscan.h"
#include "sync.h"

int failures = 0;

int main(void) {
    FILE* file = fopen(QR_SAMPLE, "rb");
    CHECK(file != NULL);
    if (!file) return 1;
    int w = 0, h = 0, max = 0;
    CHECK(fscanf(file, "P5 %d %d %d", &w, &h, &max) == 3 && w == 400 && h == 240 && max == 255);
    fgetc(file);
    static uint8_t grey[400 * 240];
    static uint16_t rgb[400 * 240];
    CHECK(fread(grey, 1, sizeof grey, file) == sizeof grey);
    fclose(file);
    for (int i = 0; i < w * h; i++) {
        unsigned v = grey[i];
        rgb[i] = (uint16_t)((v >> 3) << 11 | (v >> 2) << 5 | (v >> 3));
    }
    QrScanner* scanner = qrscan_new(w, h);
    CHECK(scanner != NULL);
    char text[256];
    size_t length = 0;
    qrscan_from_rgb565(scanner, rgb);
    CHECK(qrscan_find(scanner, text, sizeof text, &length));
    CHECK(length == strlen(text) && strncmp(text, "SN3DS1 192.0.2.10:47821 abab", 28) == 0);
    Pairing p;
    uint8_t secret[32];
    CHECK(sync_parse_qr(text, length, &p, secret) && p.port == 47821 && secret[0] == 0xcd);
    // Too small a place for the text: passed over, never cut.
    qrscan_from_rgb565(scanner, rgb);
    CHECK(!qrscan_find(scanner, text, 40, &length));
    // A picture without a code.
    memset(rgb, 0x84, sizeof rgb);
    qrscan_from_rgb565(scanner, rgb);
    CHECK(!qrscan_find(scanner, text, sizeof text, &length));
    qrscan_free(scanner);
    printf("qrscan: %s\n", failures ? "FAILED" : "ok");
    return failures ? 1 : 0;
}
