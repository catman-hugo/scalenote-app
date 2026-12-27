# Security checklist, version 1.0.3

Everything from 1.0.2 applies.

| Item | Result |
|---|---|
| New secret | The Hugging Face access token. Windows: Credential Manager. Linux: a file only this user can read, in the app's own folder (not encrypted), like the sync key. Never in the notes folder, logs or settings |
| Who sees the token | It is typed once, handed to Rust and not sent back to the interface. Sent only to addresses starting with `https://huggingface.co/`; redirected requests never carry it |
| What a model can reach | A model gets only the text and pictures ScaleNote puts in the question (the open page, its drawing and slides, parts of other pages). It has no tools and cannot open files, settings, keys or connections. Passwords or addresses typed into a page are part of that page and are read with it |
| Formatted answers | A model's Markdown is built as elements with text only, never as HTML; no pictures are loaded and links cannot be pressed |
| Token scope | Tokens with the write role are refused |
| New dependencies | Android only: `com.google.ai.edge.litertlm:litertlm-android:0.21.0` (Apache-2.0) and the Kotlin Gradle plugin 2.4.0 it needs |
| Android process | The model runs in its own process (`:assistant`), service not exported. It is the same app and user, so it is kept apart for crashes and memory, not as a security boundary |
| Model files on Android | Only a `.litertlm` file inside the app's own data folder is loaded; requests have a size limit |
| Network | Android downloads models from the project's releases only |
| Build | A check reads the public release list of this repository and fails when it passes half of what the app accepts |
