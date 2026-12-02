#include "qrscan.h"

#include <stdlib.h>
#include <string.h>

#include "../vendor/quirc/quirc.h"

struct QrScanner {
    struct quirc* quirc;
    int width, height;
};

QrScanner* qrscan_new(int width, int height) {
    QrScanner* scanner = calloc(1, sizeof *scanner);
    if (!scanner) return NULL;
    scanner->quirc = quirc_new();
    if (!scanner->quirc || quirc_resize(scanner->quirc, width, height) < 0) {
        qrscan_free(scanner);
        return NULL;
    }
    scanner->width = width;
    scanner->height = height;
    return scanner;
}

void qrscan_free(QrScanner* scanner) {
    if (!scanner) return;
    if (scanner->quirc) quirc_destroy(scanner->quirc);
    free(scanner);
}

uint8_t* qrscan_picture(QrScanner* scanner) {
    int w, h;
    return quirc_begin(scanner->quirc, &w, &h);
}

void qrscan_from_rgb565(QrScanner* scanner, const uint16_t* pixels) {
    uint8_t* grey = qrscan_picture(scanner);
    size_t count = (size_t)scanner->width * (size_t)scanner->height;
    for (size_t i = 0; i < count; i++) {
        uint16_t p = pixels[i];
        // 5, 6 and 5 bits of red, green and blue, weighted roughly as the eye sees brightness.
        unsigned r = (p >> 11) & 31, g = (p >> 5) & 63, b = p & 31;
        grey[i] = (uint8_t)((r * 8 * 77 + g * 4 * 150 + b * 8 * 29) >> 8);
    }
}

bool qrscan_find(QrScanner* scanner, char* text, size_t size, size_t* length) {
    quirc_end(scanner->quirc);
    int count = quirc_count(scanner->quirc);
    for (int i = 0; i < count; i++) {
        static struct quirc_code code;
        static struct quirc_data data;
        quirc_extract(scanner->quirc, i, &code);
        quirc_decode_error_t error = quirc_decode(&code, &data);
        if (error == QUIRC_ERROR_DATA_ECC) {
            // Seen in a mirror (a front camera, or a code shown backwards): read it flipped.
            quirc_flip(&code);
            error = quirc_decode(&code, &data);
        }
        if (error != QUIRC_SUCCESS || data.payload_len <= 0 || (size_t)data.payload_len >= size) continue;
        memcpy(text, data.payload, (size_t)data.payload_len);
        text[data.payload_len] = '\0';
        *length = (size_t)data.payload_len;
        return true;
    }
    return false;
}
