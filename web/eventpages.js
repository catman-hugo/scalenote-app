// Extra facts about one event of a calendar from the internet (0.8.6): its own colour, and the
// ScaleNote page it is linked to. They cannot go in the calendar (it is only read, never
// changed), so they are kept in the looks file (.scalenote/folder-icons.json) under
// ":event:<calendar id>:<event uid>", the way tag colours are kept under ":tag:". That file already
// syncs entry by entry. The entry stays valid for older versions: they read "style" and
// "colour" and ignore "page".
//
// The page is kept as a name without ".md", like a link inside a page, and is found again by
// that name when the event is pressed.

import { COLOURS, withEntryFields } from "./foldericons.js";

const MAX_PAGE = 500;

/** The key of an event, or "" when it has no calendar or no id to be known by. */
export const eventKey = (event) => (event?.subscription && event?.uid ? `:event:${event.subscription}:${event.uid}` : "");

const readable = (entry) => (entry && typeof entry === "object" ? entry : {});

/** The colour name chosen for the event, or "". */
export function colourOfEvent(parsed, event) {
  const key = eventKey(event);
  const colour = key ? readable(parsed.raw[key]).colour : "";
  return COLOURS.includes(colour) ? colour : "";
}

/** The linked page's name, or "". */
export function pageOfEvent(parsed, event) {
  const key = eventKey(event);
  const page = key ? readable(parsed.raw[key]).page : "";
  return typeof page === "string" && page.length <= MAX_PAGE ? page : "";
}

const keep = (entry) => {
  const out = { style: "folder", colour: COLOURS.includes(entry.colour) ? entry.colour : "none" };
  if (typeof entry.page === "string" && entry.page) out.page = entry.page;
  return out.colour === "none" && !out.page ? null : out;
};

/** The file text after setting the event's colour ("none" takes it away); null when it cannot. */
export function withEventColour(parsed, event, colour) {
  const key = eventKey(event);
  if (!key || (colour !== "none" && !COLOURS.includes(colour))) return null;
  return withEntryFields(parsed, key, (entry) => keep({ ...entry, colour }));
}

/** The file text after linking the event to a page name ("" takes the link away). */
export function withEventPage(parsed, event, page) {
  const key = eventKey(event);
  if (!key || page.length > MAX_PAGE || /[[\]]/.test(page)) return null;
  return withEntryFields(parsed, key, (entry) => keep({ ...entry, page }));
}
