// The tutor's memory and the flashcards it proposes (1.0.5): the parts that read and write
// pages. Nothing here writes until the person has pressed Accept or Save.
//
// Memory is ordinary pages in the "Memory" folder, so it can be read, edited and deleted like
// any note, and it syncs with them.

import { backend } from "../backend.js";
import { splitFrontmatter } from "../blocks.js";
import { holdsCards, parseCards } from "../cardrules.js";
import { ensureFolder } from "../daynotes.js";
import { withProperty } from "../propertyrules.js";
import { addMemoryLines } from "./rules.js";

const FOLDER = "Memory";
const PAGE = "Learning";
const MAX_MEMORY_PAGES = 10;

const isMemoryPage = (entry) => entry.kind === "note" && /^memory\/.*\.md$/i.test(entry.path);

/** The words of every memory page, or "" when there is none. */
export async function readMemory() {
  const { entries } = await backend.tree();
  const texts = [];
  for (const entry of entries.filter(isMemoryPage).slice(0, MAX_MEMORY_PAGES)) {
    try {
      texts.push(splitFrontmatter((await backend.readNote(entry.path)).text).body.trim());
    } catch {
      // A page that cannot be read is left out.
    }
  }
  return texts.filter(Boolean).join("\n");
}

/** Adds lines to the learning page, making the folder and the page the first time. */
export async function saveMemory(lines) {
  const { entries } = await backend.tree();
  let path = entries.find((e) => isMemoryPage(e) && e.path.toLowerCase() === `${FOLDER}/${PAGE}.md`.toLowerCase())?.path;
  if (!path) path = await backend.createNote(await ensureFolder(backend, entries, FOLDER), PAGE);
  const note = await backend.readNote(path);
  const next = addMemoryLines(note.text, lines);
  if (next !== note.text) await backend.writeNote(path, next, note.version);
}

/**
 * Puts cards at the end of a page and switches cards on for it. False when the page cannot be
 * changed safely, for example when its properties are written in a way that must not be touched.
 */
export async function addCards(path, cards) {
  const note = await backend.readNote(path);
  let text = note.text;
  if (!holdsCards(text)) {
    const { front, body } = splitFrontmatter(text);
    const next = withProperty(front, "cards", "true");
    if (next === null) return false;
    text = next + body;
  }
  const before = parseCards(path, text).length;
  const lines = cards.map((card) => `${card.question} :: ${card.answer}\n`).join("");
  const made = `${text}${text.endsWith("\n") || !text ? "" : "\n"}\n${lines}`;
  // Cards written inside an unclosed code block would never be seen as cards.
  if (parseCards(path, made).length <= before) return false;
  await backend.writeNote(path, made, note.version);
  return true;
}
