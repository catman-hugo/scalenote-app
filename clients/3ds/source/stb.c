// stb_image, built once (vendor/README.md). Only the picture kinds notes use: PNG, JPEG and BMP.
// Pictures are read from memory after their size is checked, never straight from a file.
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_ONLY_BMP
#define STBI_NO_STDIO
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#define STBI_MAX_DIMENSIONS 8192
#define STB_IMAGE_IMPLEMENTATION
#include "../vendor/stb_image.h"
