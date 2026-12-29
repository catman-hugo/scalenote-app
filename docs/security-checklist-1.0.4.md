# Security checklist, version 1.0.4

Everything from 1.0.3 applies.

| Item | Result |
|---|---|
| Hugging Face token on Android | Encrypted (AES-GCM) with a key in the Android Keystore; the key cannot be read out. Only the encrypted bytes are in the app's private folder. Not tried on a real device |
| Network search for a server | A short UDP question on port 47823. Answered only to private, link-local and Tailscale addresses, and the answer is shorter than the question, so it cannot be used to flood others. It tells the server's name, public key, port and whether it is new |
| Joining without a code | A server that never had a device and has an empty notes folder accepts the first one (`first_device = off` turns this off). Otherwise a paired device that may write has to allow it, comparing a six-digit number both screens work out. At most 3 requests wait, for 5 minutes |
| Known risk | Someone on your network could claim a new server before you do. It holds no notes yet, and `scalenote-server devices` shows what is paired |
| Pictures on Android | Made small by the page, at most two, written to the app's cache as files and replaced with each question; removed when the assistant is switched off. The request has a size limit |
| Suggested changes on Android | The model's answer is read as data and goes through the same check and Accept box as on computers |
| New phone models | Downloaded from the project's releases and checked by size and SHA-256. None has been run on a phone |
| Hugging Face on Android | Same rules as on computers: only `huggingface.co` gets the token; only `.litertlm` files are offered |
| New dependencies | `jni 0.21.1` (already part of the build through the web view), Android only |
