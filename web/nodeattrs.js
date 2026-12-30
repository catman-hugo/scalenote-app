// What a block takes along when it is copied and pasted.
//
// Copying puts html on the clipboard, and pasting reads it back. A setting that is not written
// there is lost: until 1.0.8 a pasted picture was an empty block, and a callout or toggle came
// back without its title. Each setting below is written as its own data-... attribute.
//
// Html on the clipboard can come from any website, so a value is only taken when it has exactly
// the shape ScaleNote writes itself; anything else counts as not set.

import { readImage } from "./richblocks.js";

/** An editor attribute kept as `name` in copied html. `read(text)` gives the value, or undefined. */
export function copied(name, fallback, read) {
  return {
    default: fallback,
    parseHTML: (element) => {
      const text = element.getAttribute(name);
      const value = text === null ? undefined : read(text);
      return value === undefined ? fallback : value;
    },
    renderHTML: (attributes, key) => (attributes[key] === fallback || attributes[key] === null ? {} : { [name]: String(attributes[key]) }),
  };
}

/** The same for several attributes at once: { title: ["data-title", "", oneLine], ... }. */
export function copiedAttributes(list) {
  return Object.fromEntries(
    Object.entries(list).map(([key, [name, fallback, read]]) => {
      const attribute = copied(name, fallback, read);
      return [key, { ...attribute, renderHTML: (attributes) => attribute.renderHTML(attributes, key) }];
    }),
  );
}

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 300;

export const oneLine = (text) => text.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
/** The title of a toggle stands in html in the file, so characters that start html are dropped. */
export const summaryLine = (text) => oneLine(text.replace(/[<>&]/g, ""));
export const description = (text) => text.replace(/[\[\]\s]+/g, " ").slice(0, MAX_DESCRIPTION);
export const calloutKind = (text) => (/^[A-Za-z][A-Za-z0-9-]{0,40}$/.test(text) ? text.toLowerCase() : undefined);
export const foldMark = (text) => (text === "+" || text === "-" ? text : undefined);
export const yes = (text) => text === "true";
export const regionId = (text) => (/^[a-z0-9]{6,16}$/.test(text) ? text : undefined);
export const side = (text) => (/^\d{1,5}$/.test(text) && Number(text) >= 1 && Number(text) <= 10000 ? Number(text) : undefined);

/** A file in the notes folder's attachments, checked by the same rule as a picture in a page. */
export function attachmentPath(type) {
  return (text) => {
    const node = readImage(`![](${text})`);
    return node && node.type === type && node.attrs.path === text ? text : undefined;
  };
}

/** The alignment of each table column, as "left,,right". */
export function columnAligns(text) {
  const list = text.split(",").slice(0, 30).map((one) => (["left", "center", "right"].includes(one) ? one : null));
  return list.some(Boolean) ? list : undefined;
}

/** Settings of the editor itself, which must never come from pasted html (see SourceKeeper). */
export const neverCopied = (fallback = null) => ({ default: fallback, rendered: false, parseHTML: () => fallback });
