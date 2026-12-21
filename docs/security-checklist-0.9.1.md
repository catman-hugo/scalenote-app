# Security checklist, version 0.9.1

Checked by the builder by reading and automatic tests. Not an outside review. Everything from 0.9.0 applies. No new dependency.

This version lets a reader (the 3DS app) change the notes for the first time. That is the part to read closely: until now a reader could only list and fetch.

| Item | Result |
|---|---|
| A reader can send one new request, `INK`. `PUT`, `DEL`, `BASE` and `FOLDER` from a reader are still refused. `INK` from a device that is not a reader is not answered (unknown request) | Rust test (`a_reader_adds_strokes_to_chosen_drawings_and_nothing_else`), reading `exchange.rs` |
| `INK` is accepted only for `<page>.canvas.json` when `<page>.md` is one of the pages chosen for that reader. Anything else (another page, a note, a path leading out, a page with no note) is answered "no" and nothing is written | Rust tests (`only_the_drawing_of_a_chosen_page_is_a_target`, the end-to-end test) |
| What the reader sends is untrusted. At most 2 MiB; every stroke is rebuilt from known fields only (tool, colour from the fixed list, width over 0 and at most 100, at most 5,000 points, coordinates within 1,000,000, pressure 0 to 1). One bad stroke refuses the whole request; unknown keys and `__proto__` are dropped | Rust tests (`one_bad_stroke_refuses_everything`, `good_strokes_are_rebuilt_with_known_fields_only`, `a_stroke_with_too_many_points_is_refused`) |
| It only adds. Strokes go after the existing items; the rest of the drawing (paper, frames, animations, ink over the text, unknown keys) is kept; a drawing in format 1, a newer format, or one that would pass 20,000 items or 1,000,000 points is refused and left alone | Rust tests (`strokes_are_added_after_the_old_ones_and_the_rest_is_kept`, `drawings_that_cannot_be_joined_safely_are_refused`) |
| A stroke that is already in the drawing is not added twice, so a resend after a lost answer changes nothing, not even the file's bytes | Rust test (`a_resend_changes_nothing`) |
| The write goes through the same checks as every sync write: safe path, no link followed, exact-version check, atomic write; if the file changed meanwhile it is read again (three tries) and never overwritten blind | Reading `readerink.rs`, `files.rs` |
| On the 3DS, waiting strokes sit in their own files outside the notes, named by a hash of the drawing's path, with the path inside; a file whose path differs, is damaged, has another header or leads out is read as "nothing waiting" | C tests (`ink_test.c`: damaged files) |
| Limits on the 3DS side are lower than the computer's (2,000 strokes, 4,000 points a stroke, 200,000 points) and a stroke past them is dropped, never half kept | C tests (`ink_test.c`, `write_test.c`) |
| Strokes the computer turns down stay on the 3DS and are counted on screen; nothing is lost silently | Test of the real C sync code against a real service (`the_3ds_sync_code_pairs_and_syncs_with_a_real_service`) |
| No secrets, no personal data in code, tests or docs | Fake names only |

Not checked here: drawing with a real stylus, the screens (no 3DS or 3DS toolchain here; the screen code was only syntax-checked against stand-in headers), memory use on an older 3DS with a large drawing.
