# Security checklist, version 1.0.10

Everything from 1.0.9 applies.

| Item | Result |
|---|---|
| A model file of the person's own | Untrusted, and the screen says that ScaleNote has not checked it. It must be a `.gguf` file by its content, not only by its name. Only the engine reads it, in its own process, as before. The path is chosen on the system's own screen, never typed |
| Files outside the models folder | Never changed or deleted. "Remove from the list" of a file that is used where it is only forgets it (tested) |
| What is kept about it | Its path, name and size, in the app's own folder. Not in the notes, and not in the log |
| Addresses of internet calendars | Still secret: a calendar's address often is its password. The screen now gets the name of the site and nothing more; the path, the key and a port never leave the address store (tested) |
| What this device keeps | The preview only counts. Saving follows the same rule as before: only a copy that another paired device has in exactly this version is removed (tested) |
| Settings file | New values (pen buttons, layout) are read as untrusted: anything unknown becomes the default (tested) |
| What ScaleNote connects to | No new connections. The list on About now names internet calendars, which were missing from it |
| New dependencies | None |
