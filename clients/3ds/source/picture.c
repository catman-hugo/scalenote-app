#include "picture.h"

#include <stdlib.h>
#include <string.h>

#include "../vendor/stb_image.h"

bool picture_size(const unsigned char* bytes, size_t length, int* width, int* height) {
    int channels;
    if (length > PICTURE_FILE_LIMIT || length > 0x7fffffff) return false;
    return stbi_info_from_memory(bytes, (int)length, width, height, &channels) && *width > 0 && *height > 0;
}

// Shrinks by averaging: each new pixel is the mean of the block of old pixels it covers. Better
// than picking one pixel, which makes text on a slide unreadable.
static void shrink(const unsigned char* rgb, int w, int h, Pixels* out) {
    for (int y = 0; y < out->height; y++) {
        int y0 = (int)((long)y * h / out->height);
        int y1 = (int)((long)(y + 1) * h / out->height);
        if (y1 <= y0) y1 = y0 + 1;
        for (int x = 0; x < out->width; x++) {
            int x0 = (int)((long)x * w / out->width);
            int x1 = (int)((long)(x + 1) * w / out->width);
            if (x1 <= x0) x1 = x0 + 1;
            unsigned long r = 0, g = 0, b = 0, n = 0;
            // At most 8 by 8 samples per new pixel, so a huge picture does not take seconds.
            int step_y = (y1 - y0 + 7) / 8, step_x = (x1 - x0 + 7) / 8;
            for (int sy = y0; sy < y1; sy += step_y) {
                const unsigned char* row = rgb + (size_t)sy * w * 3;
                for (int sx = x0; sx < x1; sx += step_x) {
                    r += row[sx * 3];
                    g += row[sx * 3 + 1];
                    b += row[sx * 3 + 2];
                    n++;
                }
            }
            r /= n; g /= n; b /= n;
            out->pixels[(size_t)y * out->width + x] = (uint16_t)(((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3));
        }
    }
}

bool picture_decode(const unsigned char* bytes, size_t length, int max_width, int max_height, Pixels* out) {
    memset(out, 0, sizeof *out);
    int w, h;
    if (max_width < 1 || max_height < 1 || !picture_size(bytes, length, &w, &h)) return false;
    if ((long long)w * h > PICTURE_MAX_PIXELS) return false;
    int channels;
    unsigned char* rgb = stbi_load_from_memory(bytes, (int)length, &w, &h, &channels, 3);
    if (!rgb) return false;
    // Keep the shape: the smaller of the two shrink factors, and never larger than it was.
    double scale = 1.0;
    if (w > max_width) scale = (double)max_width / w;
    if (h * scale > max_height) scale = (double)max_height / h;
    out->width = (int)(w * scale + 0.5);
    out->height = (int)(h * scale + 0.5);
    if (out->width < 1) out->width = 1;
    if (out->height < 1) out->height = 1;
    out->original_width = w;
    out->original_height = h;
    out->pixels = malloc((size_t)out->width * out->height * sizeof *out->pixels);
    if (out->pixels) shrink(rgb, w, h, out);
    stbi_image_free(rgb);
    return out->pixels != NULL;
}

void pixels_free(Pixels* pixels) {
    free(pixels->pixels);
    memset(pixels, 0, sizeof *pixels);
}

#ifdef __3DS__
// The smallest power of two that holds `n`, at least 8 (one tile).
static int texture_side(int n) {
    int side = 8;
    while (side < n) side *= 2;
    return side;
}

// Where pixel (x, y) goes in a texture `width` wide: 8 by 8 tiles, and the pixels inside a tile
// in "Morton" order (x and y bits interleaved), which is how the 3DS's GPU reads textures.
static unsigned tiled_offset(unsigned x, unsigned y, unsigned width) {
    unsigned tile = ((y >> 3) * (width >> 3) + (x >> 3)) << 6;
    unsigned inside = (x & 1) | ((y & 1) << 1) | ((x & 2) << 1) | ((y & 2) << 2) | ((x & 4) << 2) | ((y & 4) << 3);
    return tile + inside;
}

bool picture_upload(const Pixels* pixels, Picture* picture) {
    memset(picture, 0, sizeof *picture);
    if (!pixels->pixels || pixels->width > PICTURE_MAX_SIDE || pixels->height > PICTURE_MAX_SIDE) return false;
    int tex_width = texture_side(pixels->width);
    int tex_height = texture_side(pixels->height);
    if (!C3D_TexInit(&picture->texture, tex_width, tex_height, GPU_RGB565)) return false;
    u16* data = (u16*)picture->texture.data;
    memset(data, 0xff, (size_t)tex_width * tex_height * sizeof *data);
    for (int y = 0; y < pixels->height; y++) {
        for (int x = 0; x < pixels->width; x++) {
            data[tiled_offset((unsigned)x, (unsigned)y, (unsigned)tex_width)] = pixels->pixels[(size_t)y * pixels->width + x];
        }
    }
    C3D_TexFlush(&picture->texture);
    C3D_TexSetFilter(&picture->texture, GPU_LINEAR, GPU_LINEAR);
    picture->width = pixels->width;
    picture->height = pixels->height;
    // The picture fills the top-left part of the texture; on the GPU, 1.0 is the top.
    picture->part.width = (u16)pixels->width;
    picture->part.height = (u16)pixels->height;
    picture->part.left = 0.0f;
    picture->part.top = 1.0f;
    picture->part.right = (float)pixels->width / tex_width;
    picture->part.bottom = 1.0f - (float)pixels->height / tex_height;
    picture->image.tex = &picture->texture;
    picture->image.subtex = &picture->part;
    picture->loaded = true;
    return true;
}

bool picture_update(const Pixels* pixels, Picture* picture) {
    if (!picture->loaded || picture->width != pixels->width || picture->height != pixels->height) {
        picture_free(picture);
        return picture_upload(pixels, picture);
    }
    u16* data = (u16*)picture->texture.data;
    for (int y = 0; y < pixels->height; y++) {
        for (int x = 0; x < pixels->width; x++) {
            data[tiled_offset((unsigned)x, (unsigned)y, (unsigned)picture->texture.width)] = pixels->pixels[(size_t)y * pixels->width + x];
        }
    }
    C3D_TexFlush(&picture->texture);
    return true;
}

void picture_free(Picture* picture) {
    if (picture->loaded) C3D_TexDelete(&picture->texture);
    picture->loaded = false;
}
#endif
