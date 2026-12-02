// Reading the pairing QR code from the camera (0.8.0). The camera gives a 400x240 picture in
// RGB565; quirc (vendor/quirc) looks for QR codes in a grey version of it.
#ifndef SCALENOTE_QRSCAN_H
#define SCALENOTE_QRSCAN_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct QrScanner QrScanner;

QrScanner* qrscan_new(int width, int height);
void qrscan_free(QrScanner* scanner);
// The grey picture to fill: width x height bytes, one per pixel.
uint8_t* qrscan_picture(QrScanner* scanner);
// Fills the grey picture from an RGB565 one of the same size.
void qrscan_from_rgb565(QrScanner* scanner, const uint16_t* pixels);
// Looks for a QR code in the grey picture. True with its text (a closing '\0' added) when one
// was read; codes that are not readable, or longer than `size`, are passed over.
bool qrscan_find(QrScanner* scanner, char* text, size_t size, size_t* length);

#endif
