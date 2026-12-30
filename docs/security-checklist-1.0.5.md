# Security checklist, version 1.0.5

Everything from 1.0.4 applies.

| Item | Result |
|---|---|
| Study progress from another device | Only from a paired device that may read the folder. Card codes and fields are checked, size and number of cards are limited, and only the study file is written |
| Memory | Off until switched on. Pages in the "Memory" folder. Written only by Accept or Save. Sent to the model on this device only, marked as preferences, at most 1200 characters |
| Known risk | A page could try to make the model propose a false memory or wrong cards. Both are shown in full, can be edited, and nothing is written without Accept |
| Flashcards | Added at the end of the open page; the only property changed is `cards: true`. Refused when the page's properties cannot be changed safely |
| New dependencies | None |
