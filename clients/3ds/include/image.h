// Slides and pictures on the 3DS (0.9.0): the laptop saves them as plain 24-bit BMP files sized
// for the top screen, and the 3DS turns each into a texture to draw. See image.c.
#ifndef SCALENOTE_IMAGE_H
#define SCALENOTE_IMAGE_H

#include <citro2d.h>
#include <stdbool.h>

/** The largest picture the 3DS takes: the GPU's textures are at most 1024 by 1024. */
#define IMAGE_MAX_SIDE 1024

typedef struct {
    C3D_Tex texture;
    Tex3DS_SubTexture part; // the part of the texture the picture fills
    C2D_Image image;
    int width;
    int height;
    bool loaded;
} Picture;

/** Loads a BMP file into `picture`. Returns false (and leaves it unloaded) when it cannot. */
bool picture_load(const char* path, Picture* picture);

/** Frees a loaded picture. */
void picture_free(Picture* picture);

#endif
