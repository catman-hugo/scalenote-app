// Loading a slide or picture from a BMP file into a texture (0.9.0).
//
// Only one kind of BMP is taken: uncompressed, 24 bits a pixel, as the laptop writes it. That
// keeps the reader small and safe; anything else is refused. The picture is copied into a
// texture whose sides are powers of two (what the GPU needs), in the GPU's own order: 8 by 8
// tiles, and the pixels inside a tile in "Morton" order (x and y bits interleaved).

#include "image.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static unsigned read16(const unsigned char* at) { return at[0] | (at[1] << 8); }
static unsigned long read32(const unsigned char* at) { return at[0] | (at[1] << 8) | ((unsigned long)at[2] << 16) | ((unsigned long)at[3] << 24); }

// The smallest power of two that holds `n`, at least 8 (one tile).
static int texture_side(int n) {
    int side = 8;
    while (side < n) side *= 2;
    return side;
}

// Where pixel (x, y) goes in a texture `width` wide, in tiles and Morton order.
static unsigned tiled_offset(unsigned x, unsigned y, unsigned width) {
    unsigned tile = ((y >> 3) * (width >> 3) + (x >> 3)) << 6;
    unsigned inside = (x & 1) | ((y & 1) << 1) | ((x & 2) << 1) | ((y & 2) << 2) | ((x & 4) << 2) | ((y & 4) << 3);
    return tile + inside;
}

bool picture_load(const char* path, Picture* picture) {
    memset(picture, 0, sizeof *picture);
    FILE* file = fopen(path, "rb");
    if (!file) return false;
    unsigned char header[54];
    bool ok = fread(header, 1, sizeof header, file) == sizeof header && header[0] == 'B' && header[1] == 'M';
    unsigned long offset = ok ? read32(header + 10) : 0;
    long width = ok ? (long)read32(header + 18) : 0;
    long raw_height = ok ? (long)(int32_t)read32(header + 22) : 0;
    unsigned bits = ok ? read16(header + 28) : 0;
    unsigned long compression = ok ? read32(header + 30) : 1;
    // Rows go bottom-up when the height is positive (the usual way), top-down when negative.
    bool bottom_up = raw_height > 0;
    long height = bottom_up ? raw_height : -raw_height;
    if (!ok || bits != 24 || compression != 0 || width < 1 || height < 1 || width > IMAGE_MAX_SIDE || height > IMAGE_MAX_SIDE) {
        fclose(file);
        return false;
    }
    int tex_width = texture_side((int)width);
    int tex_height = texture_side((int)height);
    if (!C3D_TexInit(&picture->texture, tex_width, tex_height, GPU_RGB565)) {
        fclose(file);
        return false;
    }
    u16* pixels = (u16*)picture->texture.data;
    memset(pixels, 0xff, (size_t)tex_width * tex_height * sizeof *pixels);
    size_t row_size = (size_t)((width * 3 + 3) & ~3);
    unsigned char* row = malloc(row_size);
    if (!row || fseek(file, (long)offset, SEEK_SET) != 0) {
        free(row);
        C3D_TexDelete(&picture->texture);
        fclose(file);
        return false;
    }
    for (long r = 0; r < height; r++) {
        if (fread(row, 1, row_size, file) != row_size) break;
        long y = bottom_up ? height - 1 - r : r;
        for (long x = 0; x < width; x++) {
            unsigned b = row[x * 3], g = row[x * 3 + 1], red = row[x * 3 + 2];
            u16 colour = (u16)(((red >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
            pixels[tiled_offset((unsigned)x, (unsigned)y, (unsigned)tex_width)] = colour;
        }
    }
    free(row);
    fclose(file);
    C3D_TexFlush(&picture->texture);
    C3D_TexSetFilter(&picture->texture, GPU_LINEAR, GPU_LINEAR);
    picture->width = (int)width;
    picture->height = (int)height;
    // Texture coordinates: the picture fills the top-left part; on the GPU, 1.0 is the top.
    picture->part.width = (u16)width;
    picture->part.height = (u16)height;
    picture->part.left = 0.0f;
    picture->part.top = 1.0f;
    picture->part.right = (float)width / tex_width;
    picture->part.bottom = 1.0f - (float)height / tex_height;
    picture->image.tex = &picture->texture;
    picture->image.subtex = &picture->part;
    picture->loaded = true;
    return true;
}

void picture_free(Picture* picture) {
    if (picture->loaded) C3D_TexDelete(&picture->texture);
    picture->loaded = false;
}
