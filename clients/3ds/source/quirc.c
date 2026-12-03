// quirc 1.2 (vendor/README.md), built once: finds and reads QR codes in a grey camera picture,
// for pairing with a computer (qrscan.c). The files are unchanged; this build turns off two
// warnings they give under the app's strict settings (signed/unsigned comparisons, unused callback
// parameters, and a check that is always true on ARM, where enums are unsigned), so the app's own
// code keeps every warning as an error.
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wsign-compare"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wtype-limits"
#include "../vendor/quirc/quirc.c"
#include "../vendor/quirc/decode.c"
#include "../vendor/quirc/identify.c"
#include "../vendor/quirc/version_db.c"
#pragma GCC diagnostic pop
