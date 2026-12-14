// Carries out an import plan (see importrules.js). Everything goes into one new folder, so nothing
// that was in the vault is touched. The backend is handed in so the tests can use a pretend one.
//
// Order: folder, then the pictures of a page, then the page. A page is written in one go, after its
// pictures were stored, so stopping or failing half way leaves whole pages and no half pages.

import { IMPORT_LIMITS, fillPictures, pictureIds, safeName } from "./importrules.js";

const toBase64 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

/**
 * Makes the plan's pages. `rootName` is the new folder's name, `parent` the folder it goes in ("" is the
 * top). `progress(done, total)` is told after each page and `stopped()` says whether the person pressed
 * Stop. Resolves to `{ root, pages, pictures, skipped, stopped }`. Errors from the backend end the import
 * with the pages made so far kept; the error is on the result as `failed` (its code, or "failed").
 */
export async function runImport(plan, backend, { parent = "", rootName, progress = () => {}, stopped = () => false } = {}) {
  const result = { root: null, pages: 0, pictures: 0, skipped: [...plan.skipped], stopped: false, failed: null };
  try {
    result.root = await backend.createFolder(parent, safeName(rootName, "Imported"));
    const folders = new Map([["", result.root]]);
    const ensureFolder = async (path) => {
      if (folders.has(path)) return folders.get(path);
      const cut = path.lastIndexOf("/");
      const above = await ensureFolder(cut === -1 ? "" : path.slice(0, cut));
      const made = await backend.createFolder(above, safeName(path.slice(cut + 1), "Folder"));
      folders.set(path, made);
      return made;
    };
    const stored = new Map(); // picture bytes -> path, so one picture used twice is stored once
    let pictureCount = 0;
    for (const [index, page] of plan.pages.entries()) {
      if (stopped()) {
        result.stopped = true;
        break;
      }
      const lookup = new Map();
      for (const id of new Set(pictureIds(page.markdown))) {
        const file = page.files.find((f) => f.id === id);
        if (!file || pictureCount >= IMPORT_LIMITS.maxPictures) {
          if (file) result.skipped.push({ name: file.name, reason: "too_many_pictures" });
          continue;
        }
        const key = file.key || null;
        if (key && stored.has(key)) {
          lookup.set(id, stored.get(key));
          continue;
        }
        try {
          const path = await backend.saveAttachment(file.name, toBase64(file.bytes));
          lookup.set(id, path);
          if (key) stored.set(key, path);
          pictureCount++;
          result.pictures++;
        } catch (error) {
          // A picture the app does not accept (a type or a size) is left out, the page still comes.
          result.skipped.push({ name: file.name, reason: error && error.code === "too_large" ? "picture_too_large" : "picture_refused" });
        }
      }
      const folder = await ensureFolder(page.folder);
      const path = await backend.createNote(folder, page.title);
      const empty = await backend.readNote(path);
      await backend.writeNote(path, fillPictures(page.markdown, (id) => lookup.get(id) ?? null), empty.version);
      result.pages++;
      progress(index + 1, plan.pages.length);
    }
  } catch (error) {
    result.failed = (error && error.code) || "failed";
  }
  return result;
}
