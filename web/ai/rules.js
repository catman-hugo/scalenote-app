// The assistant's choices that need no screen: which models to offer first, what of a page is
// sent with a question, and how a model's answer is read. No browser objects, so the unit
// tests call these directly.

import { pickPieces } from "./pieces.js";

// How much text goes with a question, in characters. A small model on a small computer holds about four
// thousand tokens at once, and each picture takes about a thousand of them. `large` is for a computer that holds
// twice as much and has a graphics card: without one, reading that much would take minutes.
export const TEXT_BUDGET = { plain: 6000, withPictures: 2500, large: 12000, largeWithPictures: 7000 };
export const LARGE_GRAPHICS = 4e9;
export const HISTORY_TURNS = 6;
export const MEMORY_BUDGET = 1200;

const VERDICT_ORDER = { good: 0, slow: 1, very_slow: 2, tight: 2, cannot: 3 };

// `need` is { language: "en" | "nl" | "both", vision, think }. A Dutch-only model is left out as
// soon as English is wanted. Models that run well come first, the strongest of them on top;
// among the others the smallest comes first.
export function suggestModels(models, need) {
  return models
    .filter((m) => need.language === "nl" || m.languages === "both")
    .filter((m) => !need.vision || m.vision_size > 0)
    .filter((m) => !need.think || m.think)
    .map((m) => ({ ...m, shownVerdict: need.vision ? m.verdict_vision : m.verdict, shownNeeded: need.vision ? m.needed_vision : m.needed }))
    .sort((a, b) => VERDICT_ORDER[a.shownVerdict] - VERDICT_ORDER[b.shownVerdict]
      // A model made for one job is never the one suggested for everything.
      || Boolean(a.good_for) - Boolean(b.good_for)
      || (a.shownVerdict === "good" ? b.size - a.size : a.size - b.size));
}

const verdictOf = (m) => (m.vision_size > 0 ? m.verdict_vision : m.verdict);
// A quicker model is at most half the size of the best one, and not so small that it is of no use.
const QUICK_SHARE = 0.5;
const QUICK_LEAST = 1e9;

/**
 * The few models worth choosing from on this device, by what they are for: [{ use, model }]. `best` is the
 * largest that runs well and is made for everything (at most `most` bytes: on a phone a large one answers
 * too slowly to start with), `quick` a clearly smaller one, `europe` and `code` the ones made for that.
 * A use without a model that runs well is left out. When nothing runs well, the smallest is `only`.
 */
export function pickModels(models, { most = Infinity } = {}) {
  const good = models.filter((m) => verdictOf(m) === "good");
  const largest = (list) => list.reduce((a, b) => (a && a.size >= b.size ? a : b), null);
  const general = good.filter((m) => !m.good_for && m.languages === "both" && m.size <= most);
  const best = largest(general);
  const picks = [];
  if (best) {
    picks.push({ use: "best", model: best });
    const quick = largest(general.filter((m) => m.size <= best.size * QUICK_SHARE && m.size >= QUICK_LEAST));
    if (quick) picks.push({ use: "quick", model: quick });
  }
  for (const use of ["europe", "code"]) {
    const model = largest(good.filter((m) => m.good_for === use && m.size <= most));
    if (model) picks.push({ use, model });
  }
  if (!picks.length && models.length) picks.push({ use: "only", model: models.reduce((a, b) => (a.size <= b.size ? a : b)) });
  return picks;
}

// How fast a download goes and how long it still takes, from what arrived in the last seconds.
// An average over the whole download would answer too slowly when the connection changes.
const SPEED_WINDOW = 15_000;

export function downloadMeter() {
  let samples = [];
  return (done, total, now) => {
    // A new download (or one that starts again) has nothing to do with the last one.
    if (samples.length && done < samples.at(-1).done) samples = [];
    samples.push({ done, now });
    while (samples.length > 2 && now - samples[1].now >= SPEED_WINDOW) samples.shift();
    const first = samples[0];
    const seconds = (now - first.now) / 1000;
    // The first moments are too jumpy to say anything.
    if (seconds < 2 || done <= first.done) return { speed: 0, left: null };
    const speed = (done - first.done) / seconds;
    return { speed, left: (total - done) / speed };
  };
}

export const gigabytes = (bytes) => (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0);

// The text is someone's notes, possibly from another person, so it is marked as something to
// read. Its own closing marks are removed so it cannot pretend to end early.
const fenced = (tag, title, text) => `<${tag} title="${title.replace(/["<>]/g, "")}">\n${text.replace(/<\/?(page|other-page|drawing-notes|slide-text|memory)\b[^>]*>/gi, "")}\n</${tag}>`;

/** Whether anything of the notes goes with a question. `context` is as for buildMessages. */
export const hasMaterial = (context) => Boolean([context.page, context.drawingNotes, context.slideText].some((text) => text?.trim()) || context.images?.length || context.related?.length);

/** How much fits on this device. `status` is the answer of ai_status. */
export const isLarge = (status) => Boolean(!status.phone && status.context >= 8192 && status.vram >= LARGE_GRAPHICS);

// Divides the room: the open page comes first, but what else was asked for keeps a part of it, or switching on
// "other pages" would do nothing next to a long page.
const OTHERS_SHARE = 0.4;
const EARLIER_SHARE = 1 / 3;

/**
 * Builds the messages for one question. `context` is { title, page, related, drawingNotes, slideText, memory,
 * images }, and `large` says that the device holds more. Returns { messages, cut, read }: `cut` says the page did
 * not fit whole, and `read` holds the titles of the other pages that really went along.
 */
export function buildMessages({ system, question, history = [], context = {}, large = false }) {
  const images = context.images || [];
  let room = large ? (images.length ? TEXT_BUDGET.largeWithPictures : TEXT_BUDGET.large) : images.length ? TEXT_BUDGET.withPictures : TEXT_BUDGET.plain;
  const others = [["drawing-notes", context.title || "", context.drawingNotes, 1500], ["slide-text", context.title || "", context.slideText, 2000], ...(context.related || []).map((other) => ["other-page", other.title, other.excerpt, 1200])]
    .filter(([, , text]) => text?.trim())
    .map(([tag, title, text, most]) => ({ tag, title, text, size: Math.min(text.length, most) }));
  const page = context.page?.trim() ? context.page : "";
  const memory = (context.memory || "").trim() ? context.memory.slice(0, MEMORY_BUDGET) : "";
  const asked = others.reduce((sum, other) => sum + other.size, 0);
  room -= memory.length;

  // The newest talk first, until its share is full: a long talk must not push the page out.
  const before = [];
  let talk = Math.max(Math.floor(room * EARLIER_SHARE), room - page.length - asked);
  for (const message of history.slice(-HISTORY_TURNS).reverse()) {
    const text = message.text.slice(0, Math.min(1500, talk));
    if (!text) break;
    before.unshift({ role: message.role, text, images: [] });
    talk -= text.length;
  }
  // Several models refuse a talk that does not begin with the person.
  while (before.length && before[0].role !== "user") before.shift();
  room -= before.reduce((sum, message) => sum + message.text.length, 0);
  // "And why is that?" is about what was asked before it.
  const about = [question, history.findLast((m) => m.role === "user")?.text.slice(0, 300)].filter(Boolean).join(" ");

  const forOthers = Math.min(asked, Math.max(room - page.length, Math.floor(room * OTHERS_SHARE)));
  const picked = pickPieces(page, about, room - forOthers);

  const parts = [];
  // What the person saved about how they learn goes first.
  if (memory) parts.push(fenced("memory", "", memory));
  if (page) parts.push(fenced("page", context.title || "", picked.text));
  const read = [];
  for (const other of others) {
    const { text } = pickPieces(other.text, about, Math.floor((forOthers * other.size) / asked));
    if (!text.trim()) continue;
    parts.push(fenced(other.tag, other.title, text));
    if (other.tag === "other-page") read.push(other.title);
  }
  return {
    messages: [{ role: "system", text: system, images: [] }, ...before, { role: "user", text: [...parts, question].join("\n\n"), images }],
    cut: picked.cut,
    read,
  };
}

// The answer to "suggest a change". A model that did not keep to the shape is shown as a plain
// answer with nothing to accept.
export function readProposal(text) {
  try {
    const value = JSON.parse(proposalData(text));
    const word = (key) => (typeof value[key] === "string" ? value[key] : "");
    const action = ["replace", "append"].includes(value.action) ? value.action : "none";
    const change = action === "none" || !word("text") ? null : { action, find: word("find"), text: word("text") };
    return { reply: word("reply"), change };
  } catch {
    return { reply: text, change: null };
  }
}

// A computer's engine is made to answer with the data alone. A phone's cannot be made to, and
// small models like to put a code fence or a sentence around it, so the data is picked out. A
// plain answer that only happens to hold braces is left as it is.
function proposalData(text) {
  const inside = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return typeof JSON.parse(inside).action === "string" ? inside : text;
  } catch {
    return text;
  }
}

// The pictures a page shows, as the addresses written in it.
export function pictureAddresses(markdown) {
  const found = [];
  for (const match of markdown.matchAll(/!\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))[^)]*\)/g)) {
    const address = match[1] || match[2];
    if (!/^[a-z][a-z0-9+.-]*:/i.test(address) && !found.includes(address)) found.push(address);
  }
  return found;
}

// The rectangle around a drawing's items, or null when there are none.
export function drawingBounds(items) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = (x, y) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  };
  for (const item of items) {
    if (item.points) for (const [x, y] of item.points) include(x, y);
    else if (item.tool === "shape") {
      include(item.a[0], item.a[1]);
      include(item.b[0], item.b[1]);
    } else {
      include(item.x, item.y);
      include(item.x + item.w, item.y + item.h);
    }
  }
  return left === Infinity ? null : { x: left - 16, y: top - 16, w: right - left + 32, h: bottom - top + 32 };
}

// The cards in a model's answer, one "Question :: Answer" a line. Small models add numbers,
// bold type and "Q:" in front, so those are taken off. Anything else in the answer is left out.
const MAX_PROPOSED_CARDS = 20;

export function readCards(answer) {
  const cards = [];
  const seen = new Set();
  for (const raw of String(answer).split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/\*\*/g, "").trim();
    // Spaces around the colons may miss on one side, or on both after a question mark; "std::vector" is no card.
    const parts = /^(.+?)(?:\s+:::?\s*|:::?\s+|(?<=\?):::?)(.+)$/.exec(line);
    if (!parts || line.startsWith("#")) continue;
    const question = parts[1].replace(/^(?:Q|Question)\s*:\s*/i, "").trim().slice(0, 500);
    const reply = parts[2].replace(/^(?:A|Answer)\s*:\s*/i, "").trim().slice(0, 500);
    if (!question || !reply || seen.has(question.toLowerCase())) continue;
    seen.add(question.toLowerCase());
    cards.push({ question, answer: reply });
    if (cards.length === MAX_PROPOSED_CARDS) break;
  }
  return cards.length ? cards : withoutColons(String(answer));
}

// Small models forget the two colons and write "What is a cuticle? A waxy layer." Read only when there is
// not one real card and at least three lines look like that, so an ordinary answer never becomes cards.
function withoutColons(answer) {
  const cards = [];
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/\*\*/g, "").trim();
    const parts = /^([^?]{5,300}\?)\s*(?:[-–—:]\s*)?(\S.{0,299})$/.exec(line);
    if (parts && !parts[2].includes("?")) cards.push({ question: parts[1].trim(), answer: parts[2].trim() });
  }
  return cards.length >= 3 ? cards.slice(0, MAX_PROPOSED_CARDS) : [];
}

// Takes the "REMEMBER: ..." lines out of an answer. They are only offers: nothing is saved
// until the person accepts.
export function takeMemories(answer) {
  const memories = [];
  const kept = [];
  for (const line of String(answer).split("\n")) {
    const match = /^\s*(?:[-*]\s*)?\**REMEMBER:\**\s*(.+?)\**\s*$/i.exec(line);
    if (!match) kept.push(line);
    else if (memories.length < 3) memories.push(match[1].slice(0, 200));
  }
  return { text: kept.join("\n").trim(), memories };
}

// The memory page with these lines added. Lines it already has are not written twice.
export function addMemoryLines(text, lines) {
  const have = new Set(text.split(/\r?\n/).map((line) => line.replace(/^[-*]\s+/, "").trim().toLowerCase()));
  const added = [];
  for (const line of lines.map((l) => l.replace(/\s+/g, " ").replace(/^[-*]\s+/, "").trim())) {
    if (!line || have.has(line.toLowerCase())) continue;
    have.add(line.toLowerCase());
    added.push(`- ${line}\n`);
  }
  if (!added.length) return text;
  return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${added.join("")}`;
}
