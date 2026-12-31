// The assistant's choices that need no screen: which models to offer first, what of a page is
// sent with a question, and how a model's answer is read. No browser objects, so the unit
// tests call these directly.

// How much page text goes with a question. A small model on a small computer holds about four
// thousand tokens at once, and each picture takes about a thousand of them.
export const TEXT_BUDGET = { plain: 6000, withPictures: 2500 };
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

// Builds the messages for one question. `context` is { title, page, related, drawingNotes,
// slideText, memory, images }. Returns { messages, cut } where `cut` says the page did not fit whole.
export function buildMessages({ system, question, history = [], context = {} }) {
  const images = context.images || [];
  let room = images.length ? TEXT_BUDGET.withPictures : TEXT_BUDGET.plain;
  let cut = false;
  const parts = [];
  const add = (tag, title, text, atMost = room) => {
    if (!text || !text.trim()) return false;
    const limit = Math.min(room, atMost);
    if (limit <= 0) return true;
    const piece = text.slice(0, limit);
    parts.push(fenced(tag, title, piece));
    room -= piece.length;
    return piece.length < text.length;
  };
  // What the person saved about how they learn goes first, so a long page cannot crowd it out.
  add("memory", "", context.memory, MEMORY_BUDGET);
  cut = add("page", context.title || "", context.page);
  add("drawing-notes", context.title || "", context.drawingNotes, 1500);
  add("slide-text", context.title || "", context.slideText, 2000);
  for (const other of context.related || []) add("other-page", other.title, other.excerpt, 1200);
  const before = history.slice(-HISTORY_TURNS).map((m) => ({ role: m.role, text: m.text.slice(0, 1500), images: [] }));
  return {
    messages: [{ role: "system", text: system, images: [] }, ...before, { role: "user", text: [...parts, question].join("\n\n"), images }],
    cut,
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
