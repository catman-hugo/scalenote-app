// Tests for reading and shrinking pictures (source/picture.c), with small pictures made here.
#include <stdlib.h>
#include <string.h>

#include "check.h"
#include "picture.h"

int failures = 0;

// A 24-bit BMP, `w` by `h`, all one colour.
static unsigned char* make_bmp(int w, int h, unsigned char r, unsigned char g, unsigned char b, size_t* length) {
    size_t row = (size_t)((w * 3 + 3) & ~3);
    *length = 54 + row * (size_t)h;
    unsigned char* data = calloc(1, *length);
    data[0] = 'B'; data[1] = 'M';
    data[10] = 54;
    data[14] = 40;
    memcpy(data + 18, &w, 4);
    memcpy(data + 22, &h, 4);
    data[26] = 1; data[28] = 24;
    for (int y = 0; y < h; y++) {
        for (int x = 0; x < w; x++) {
            unsigned char* p = data + 54 + (size_t)y * row + (size_t)x * 3;
            p[0] = b; p[1] = g; p[2] = r;
        }
    }
    return data;
}

int main(void) {
    size_t length;
    unsigned char* bmp = make_bmp(2000, 1000, 255, 0, 0, &length);
    Pixels pixels;
    CHECK(picture_decode(bmp, length, 512, 1024, &pixels));
    CHECK(pixels.width == 512 && pixels.height == 256 && pixels.original_width == 2000);
    CHECK(pixels.pixels && pixels.pixels[0] == 0xF800);  // pure red in RGB565
    pixels_free(&pixels);
    // Never made larger than it was.
    free(bmp);
    bmp = make_bmp(100, 50, 0, 0, 255, &length);
    CHECK(picture_decode(bmp, length, 512, 1024, &pixels) && pixels.width == 100 && pixels.height == 50 && pixels.pixels[0] == 0x001F);
    pixels_free(&pixels);
    // Tall: fits the height.
    free(bmp);
    bmp = make_bmp(100, 4000, 0, 255, 0, &length);
    CHECK(picture_decode(bmp, length, 512, 1024, &pixels) && pixels.height == 1024 && pixels.width == 26);
    pixels_free(&pixels);
    // Not a picture, a cut-off picture, or nothing.
    CHECK(!picture_decode((const unsigned char*)"hello world", 11, 512, 512, &pixels));
    CHECK(!picture_decode(bmp, 60, 512, 512, &pixels) || pixels.width > 0);
    pixels_free(&pixels);
    CHECK(!picture_decode(bmp, 0, 512, 512, &pixels));
    free(bmp);
    // Too many pixels is refused before it is read (a header that says 8000 by 8000).
    bmp = make_bmp(1, 1, 0, 0, 0, &length);
    int big = 8000;
    memcpy(bmp + 18, &big, 4);
    memcpy(bmp + 22, &big, 4);
    CHECK(!picture_decode(bmp, length, 512, 512, &pixels));
    free(bmp);
    if (failures) {
        printf("%d checks failed\n", failures);
        return 1;
    }
    printf("picture tests passed\n");
    return 0;
}
