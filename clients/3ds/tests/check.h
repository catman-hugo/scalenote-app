// A tiny test helper shared by the tests: CHECK prints the failing line and counts it.
#ifndef SCALENOTE_CHECK_H
#define SCALENOTE_CHECK_H
#include <stdio.h>
extern int failures;
#define CHECK(condition) do { \
    if (!(condition)) { printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #condition); failures++; } \
} while (0)
#endif
