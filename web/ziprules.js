// Reading a zip file that came from somewhere else (a Word file, a Notion export). Everything
// inside is untrusted: the number of entries, the sizes and the names are all checked here,
// before and after unpacking, and nothing from it is ever run. The unpacking itself is done by
// fflate (pinned in package.json), a small widely used library; this file only sets the limits.

import { unzipSync } from "fflate";

export const ZIP_LIMITS = {
  maxFileBytes: 200 * 1024 * 1024, // the zip file itself
  maxEntries: 20000,
  maxEntryBytes: 64 * 1024 * 1024, // one unpacked file
  maxTotalBytes: 512 * 1024 * 1024, // all files together, unpacked
};

const problem = (code) => Object.assign(new Error(code), { code });

/** A name from inside a zip made safe: forward slashes, no empty or dot segments, no drive letters. */
export function cleanEntryName(name) {
  const parts = String(name).replace(/\\/g, "/").split("/");
  const kept = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") return null;
    kept.push(part);
  }
  if (!kept.length || /^[a-zA-Z]:$/.test(kept[0])) return null;
  return kept.join("/");
}

/**
 * Unpacks `bytes` (a Uint8Array) into a Map from clean name to Uint8Array. `accept(name)` may
 * leave files out before they are unpacked (their data is then never made). Throws an error with
 * a `code`: "not_zip", "zip_too_big", "zip_too_many" or "zip_too_large".
 */
export function readZip(bytes, accept = () => true, limits = ZIP_LIMITS) {
  if (!(bytes instanceof Uint8Array) || bytes.length > limits.maxFileBytes) throw problem("zip_too_big");
  let declared = 0;
  let entries = 0;
  let found;
  const wanted = new Set();
  try {
    found = unzipSync(bytes, {
      filter(info) {
        const name = cleanEntryName(info.name);
        if (name === null || info.name.endsWith("/")) return false;
        entries++;
        if (entries > limits.maxEntries) throw problem("zip_too_many");
        if (!accept(name)) return false;
        // The sizes written in the file can be false, so they are checked again on what comes out.
        if (info.originalSize > limits.maxEntryBytes) throw problem("zip_too_large");
        declared += info.originalSize;
        if (declared > limits.maxTotalBytes) throw problem("zip_too_large");
        wanted.add(info.name);
        return true;
      },
    });
  } catch (error) {
    if (error && typeof error.code === "string") throw error;
    throw problem("not_zip");
  }
  const files = new Map();
  let total = 0;
  for (const [rawName, data] of Object.entries(found)) {
    const name = cleanEntryName(rawName);
    if (name === null) continue;
    total += data.length;
    if (data.length > limits.maxEntryBytes || total > limits.maxTotalBytes) throw problem("zip_too_large");
    files.set(name, data);
  }
  return files;
}

const decoder = new TextDecoder("utf-8", { fatal: false });

/** Bytes as text, without a byte order mark. */
export function textOf(bytes) {
  const text = decoder.decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
