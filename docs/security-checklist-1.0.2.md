# Security checklist, version 1.0.2

Everything from 1.0.1 applies.

| Item | Result |
|---|---|
| New program run | `nvidia-smi` with fixed arguments, to read the graphics card's name and memory; its output is only read as two values |
| New files read | `mem_info_vram_total` under `/sys/class/drm` (Linux) |
| Dependencies | None added or changed |
| Network | No change |
