#!/usr/bin/env python3
"""Puts the files listed in models/catalog.json into the project's own release.

Each file is fetched from its publisher at the pinned revision, fetched in plain pieces when it is
too large for a release file, checked against the SHA-256 in the list, and uploaded. A file
that is already there is skipped, so running it again only adds what is missing. Run by
.github/workflows/models.yml; the names must match `pieces` in core/src/ai/download.rs.

`--plan` only prints what would be uploaded.
"""
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

CATALOG = Path(__file__).resolve().parent.parent / "models" / "catalog.json"


def files(catalog):
    """Every file as (name in the release, address at the publisher, size, sha256)."""
    engine = catalog["engine"]
    for system in ("linux", "windows"):
        item = engine[system]
        yield item["name"], engine["upstream"] + item["name"], item["size"], item["sha256"]
    for model in catalog["models"] + catalog.get("phoneModels", []):
        for item in (model["file"], model["vision"]):
            if item:
                url = f"https://huggingface.co/{model['repo']}/resolve/{model['revision']}/{item['name']}"
                yield f"{model['id']}--{item['name']}", url, item["size"], item["sha256"]


def pieces(name, size, part_size):
    if size <= part_size:
        return [(name, size)]
    count = (size + part_size - 1) // part_size
    return [(f"{name}.part{i:02}", min(part_size, size - i * part_size)) for i in range(count)]


def run(*command, **options):
    return subprocess.run(command, check=True, **options)


def main():
    catalog = json.loads(CATALOG.read_text())
    release, part_size = catalog["release"], catalog["partSize"]
    wanted = [(name, url, size, sha, pieces(name, size, part_size)) for name, url, size, sha in files(catalog)]
    if "--plan" in sys.argv:
        for *_, parts in wanted:
            for part, size in parts:
                print(part, size)
        return
    if subprocess.run(["gh", "release", "view", release], capture_output=True).returncode != 0:
        run("gh", "release", "create", release, "--latest=false", "--title", "Assistant models and engine",
            "--notes", "Files the optional assistant downloads. Unchanged copies of what their publishers released; see models/catalog.json for sources, licences and SHA-256.")
    view = run("gh", "release", "view", release, "--json", "assets", capture_output=True, text=True)
    there = {a["name"]: a["size"] for a in json.loads(view.stdout)["assets"]}
    for name, url, size, sha, parts in wanted:
        if all(there.get(part) == length for part, length in parts):
            print("already there:", name)
            continue
        if not transfer(release, name, url, sha, parts):
            sys.exit(f"{name}: the download does not match the list")


def transfer(release, name, url, sha, parts):
    """One piece at a time: the largest models do not fit on the machine's disk whole.

    The checksum covers the whole file, so it is only known after the last piece. When it is
    wrong, the pieces just uploaded are taken out again.
    """
    digest = hashlib.sha256()
    start = 0
    for part, length in parts:
        with tempfile.TemporaryDirectory() as folder:
            piece = Path(folder) / part
            wanted = [] if len(parts) == 1 else ["--range", f"{start}-{start + length - 1}"]
            run("curl", "-sSfL", "--retry", "3", *wanted, "-o", str(piece), url)
            with piece.open("rb") as source:
                for block in iter(lambda: source.read(1 << 20), b""):
                    digest.update(block)
            # A single-piece file is checked before it goes up.
            if len(parts) == 1 and digest.hexdigest() != sha:
                return False
            run("gh", "release", "upload", release, str(piece), "--clobber")
        start += length
    if digest.hexdigest() == sha:
        return True
    for part, _ in parts:
        run("gh", "release", "delete-asset", release, part, "--yes")
    return False


if __name__ == "__main__":
    main()
