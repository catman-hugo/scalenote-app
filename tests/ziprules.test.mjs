import { test } from "node:test";
import assert from "node:assert/strict";
import { strToU8, zipSync } from "fflate";
import { cleanEntryName, readZip, textOf, ZIP_LIMITS } from "../web/ziprules.js";

test("entry names are made safe", () => {
  assert.equal(cleanEntryName("a/b.md"), "a/b.md");
  assert.equal(cleanEntryName("a\\b.md"), "a/b.md");
  assert.equal(cleanEntryName("/abs/x.md"), "abs/x.md");
  assert.equal(cleanEntryName("./x.md"), "x.md");
  assert.equal(cleanEntryName("../x.md"), null);
  assert.equal(cleanEntryName("a/../../x.md"), null);
  assert.equal(cleanEntryName("C:/x.md"), null);
  assert.equal(cleanEntryName(""), null);
});

test("files are read, folders left out, and unwanted files never unpacked", () => {
  const zip = zipSync({ "a.txt": strToU8("hello"), "d/b.txt": strToU8("world"), "skip.bin": new Uint8Array(100) });
  const all = readZip(zip);
  assert.equal(textOf(all.get("a.txt")), "hello");
  assert.equal(textOf(all.get("d/b.txt")), "world");
  const some = readZip(zip, (name) => name.endsWith(".txt"));
  assert.deepEqual([...some.keys()].sort(), ["a.txt", "d/b.txt"]);
});

test("a name that climbs out is left out", () => {
  const zip = zipSync({ "../evil.txt": strToU8("x"), "ok.txt": strToU8("y") });
  assert.deepEqual([...readZip(zip).keys()], ["ok.txt"]);
});

test("something that is not a zip is refused with a code", () => {
  assert.throws(() => readZip(strToU8("just text, not a zip at all")), { code: "not_zip" });
  assert.throws(() => readZip(new Uint8Array(0)), { code: "not_zip" });
});

test("limits: too many entries, one file too large, all files too large, zip too big", () => {
  const many = zipSync(Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, strToU8("x")])));
  assert.throws(() => readZip(many, () => true, { ...ZIP_LIMITS, maxEntries: 3 }), { code: "zip_too_many" });
  const big = zipSync({ "big.bin": new Uint8Array(100000) });
  assert.throws(() => readZip(big, () => true, { ...ZIP_LIMITS, maxEntryBytes: 1000 }), { code: "zip_too_large" });
  const two = zipSync({ "a.bin": new Uint8Array(600), "b.bin": new Uint8Array(600) });
  assert.throws(() => readZip(two, () => true, { ...ZIP_LIMITS, maxTotalBytes: 1000 }), { code: "zip_too_large" });
  assert.throws(() => readZip(big, () => true, { ...ZIP_LIMITS, maxFileBytes: 10 }), { code: "zip_too_big" });
});

test("a zip that lies about the size of a file cannot make more data than it says", () => {
  const zip = zipSync({ "big.bin": new Uint8Array(1_000_000) });
  const lie = zip.slice();
  const view = new DataView(lie.buffer);
  for (let i = 0; i < lie.length - 4; i++) {
    if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 10, true);
    if (view.getUint32(i, true) === 0x04034b50) view.setUint32(i + 22, 10, true);
  }
  let size = 0;
  try {
    size = readZip(lie, () => true, { ...ZIP_LIMITS, maxEntryBytes: 1000 }).get("big.bin")?.length ?? 0;
  } catch {
    size = 0;
  }
  assert.ok(size <= 1000);
});

test("a byte order mark is dropped from text", () => {
  assert.equal(textOf(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69])), "hi");
});
