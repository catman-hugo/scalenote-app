// Pictures in pages (PNG, JPEG, BMP, also the pages of a PDF added as pictures): read, made small
// enough for the 3DS, and turned into a texture. Reading and shrinking need no screen, so the tests
// run them on a computer; only the texture part is for the 3DS.
#ifndef SCALENOTE_PICTURE_H
#define SCALENOTE_PICTURE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PICTURE_FILE_LIMIT (16 * 1024 * 1024)
#define PICTURE_MAX_PIXELS (12 * 1024 * 1024)  // before shrinking; bigger pictures are refused
#define PICTURE_MAX_SIDE 1024                  // the biggest texture the 3DS takes

typedef struct {
    uint16_t* pixels;  // RGB565, row by row
    int width, height;
    int original_width, original_height;
} Pixels;

// Reads a picture file of at most PICTURE_FILE_LIMIT bytes and shrinks it to fit `max_width` by
// `max_height` (never larger than it was). False when it is not a picture this can read.
bool picture_decode(const unsigned char* bytes, size_t length, int max_width, int max_height, Pixels* out);
// Only the size, without reading the whole picture.
bool picture_size(const unsigned char* bytes, size_t length, int* width, int* height);
void pixels_free(Pixels* pixels);

#ifdef __3DS__
#include <citro2d.h>

typedef struct {
    C3D_Tex texture;
    Tex3DS_SubTexture part;
    C2D_Image image;
    int width, height;
    bool loaded;
} Picture;

// Puts `pixels` into a texture with power-of-two sides, in the GPU's tiled order.
bool picture_upload(const Pixels* pixels, Picture* picture);
void picture_free(Picture* picture);
// Puts new pixels of the same size into a texture made by picture_upload (the camera picture,
// every frame), or makes it the first time.
bool picture_update(const Pixels* pixels, Picture* picture);
#endif

#endif
