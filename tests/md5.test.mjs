import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { md5 } from "../web/md5.js";

const bytes = (text) => new TextEncoder().encode(text);

test("md5 gives the answers of RFC 1321", () => {
  assert.equal(md5(bytes("")), "d41d8cd98f00b204e9800998ecf8427e");
  assert.equal(md5(bytes("a")), "0cc175b9c0f1b6a831c399e269772661");
  assert.equal(md5(bytes("abc")), "900150983cd24fb0d6963f7d28e17f72");
  assert.equal(md5(bytes("message digest")), "f96b697d7cb7938d525a2f31aaf161d0");
  assert.equal(md5(bytes("abcdefghijklmnopqrstuvwxyz")), "c3fcd3d76192e4007dfb496cca67e13b");
  assert.equal(md5(bytes("12345678901234567890123456789012345678901234567890123456789012345678901234567890")), "57edf4a22be3c955ac49da2e2107b67a");
});

test("md5 agrees with node for lengths around the block edge and for random bytes", () => {
  for (const length of [0, 1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 121, 1000, 100000]) {
    const data = new Uint8Array(length);
    for (let i = 0; i < length; i++) data[i] = (i * 31 + length) & 255;
    assert.equal(md5(data), createHash("md5").update(data).digest("hex"), `length ${length}`);
  }
});
