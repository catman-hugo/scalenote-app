// Colours for tags (0.8.5). A tag's colour is kept in the same small hidden file as the folder
// and page looks (.scalenote/folder-icons.json, see foldericons.js), under the key ":tag:<name>"
// with the name in lower case, since "#Plan" and "#plan" are one tag. Why the same file: it already
// syncs entry by entry between devices, and a colour set on one device then shows on the others
// without a new kind of file. No page or folder path can start with ":tag:" in practice, and
// page paths end in ".md", which a tag name cannot contain, so the keys cannot meet.
//
// Only the colour is used; the entry's style stays "folder", which readEntry accepts. Everything
// here works on the parsed file from foldericons.js and returns new file text, like withIcon.

import { COLOURS, COLOUR_HEX, has, withIcon } from "./foldericons.js";

export const TAG_PREFIX = ":tag:";
const MAX_NAME = 100;

/** The key a tag name is stored under. */
export const colourKey = (name) => TAG_PREFIX + String(name).replace(/^#/, "").toLowerCase();

/** Every tag colour in the parsed file, as { lower case tag name: colour name }. */
export function tagColours(parsed) {
  const colours = Object.create(null);
  for (const [key, look] of Object.entries(parsed.icons)) {
    if (!key.startsWith(TAG_PREFIX) || look.colour === "none") continue;
    colours[key.slice(TAG_PREFIX.length)] = look.colour;
  }
  return colours;
}

/** The colour (as a CSS value) for a tag name, or "" when it has none. */
export function hexOfTag(colours, name) {
  const colour = colours[String(name).replace(/^#/, "").toLowerCase()];
  return colour && has(COLOUR_HEX, colour) ? COLOUR_HEX[colour] : "";
}

/** The file text after giving a tag a colour ("none" takes it away); null when it cannot change. */
export function withTagColour(parsed, name, colour) {
  const bare = String(name).replace(/^#/, "");
  if (!bare || bare.length > MAX_NAME) return null;
  if (colour !== "none" && !COLOURS.includes(colour)) return null;
  return withIcon(parsed, colourKey(bare), "folder", colour);
}

/**
 * The file text after a tag was renamed or merged into another: the colour of `from` (and of
 * the tags inside it, "from/x" becoming "to/x") moves to `to`. A tag that already has a colour
 * keeps it, so merging never repaints the tag that stays. Null when nothing needs to change.
 */
export function withTagMoved(parsed, from, to) {
  if (parsed.readOnly) return null;
  const a = colourKey(from);
  const b = colourKey(to);
  const raw = { ...parsed.raw };
  let changed = false;
  for (const [key, value] of Object.entries(parsed.raw)) {
    if (key !== a && !key.startsWith(`${a}/`)) continue;
    const target = b + key.slice(a.length);
    delete raw[key];
    if (!has(raw, target)) Object.defineProperty(raw, target, { value, enumerable: true, writable: true, configurable: true });
    changed = true;
  }
  return changed ? JSON.stringify({ format: 1, icons: raw }) : null;
}
