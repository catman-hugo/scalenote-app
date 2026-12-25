# Security checklist, version 1.0.1 (the AI assistant)

Checked by the builder by reading and automatic tests. Not an outside review.

| Item | Result |
|---|---|
| Off by default | A browser test: no assistant element exists and its file is not loaded until the switch is on; switching off removes them and stops the engine |
| Which files are accepted | Only the sizes and SHA-256 values in `models/catalog.json`; tests for a wrong download and a wrong added file. Names cannot leave the folder (test) |
| Downloads | HTTPS only (test that plain HTTP is refused) |
| The engine | 127.0.0.1 only, random key in a file readable by this user (Linux), no web page, no tools, `--offline`; the llama.cpp part that takes work from other computers is removed after unpacking. A request with a wrong key is refused (run against the real engine) |
| What reaches the engine | Built in Rust from known fields; a picture must be inside the message, so no address is ever fetched (test) |
| Instructions hidden in notes | Page text is marked as material and cannot close its own mark. A model can still be fooled; it has no tools, and a change needs Accept |
| Changing pages | Only after Accept, only the open page, the part to replace must be there once, old page kept in history (tests) |
| What is logged | Error codes only; never a question, an answer or a page |
| Secrets | The engine key is new at each start and removed when the engine stops |
| Page content security policy | Unchanged; the browser tests run under it |
| Network | New: downloads from GitHub releases, only after pressing Download. Said in Settings, Privacy |

Open: a crash of ScaleNote can leave the engine running (it still needs the key). On Windows the key file relies on the app folder being private to the user. The engine and models are other people's code and data; a flaw in how llama.cpp reads them is possible, which is why only listed files are accepted. Not checked: Windows, a graphics card, the packaged app.
