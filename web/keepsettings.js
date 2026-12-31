// Settings, Storage: the screen "What this device keeps". The four kinds for all folders, a choice for
// each folder, and at the bottom what the choices would free or bring before anything is done. The
// rules are in Rust (core/src/sync/keep.rs); a folder's own menu has the same choice for one folder.

import { KINDS, kindLetters, kindSet } from "./offlinerules.js";
import { button, choice, make, report, row, section, toggle } from "./settingparts.js";
import { openSettingsPage } from "./settings.js";
import { sizeText } from "./storagepanel.js";
import { strings } from "./strings.js";

const ALL = "tdif";
// The ready choices of a folder: letters as keep.rs reads them.
const WAYS = [ALL, "td", "t", "-"];
const SAME = "same";
const OWN = "own";
const MATCHES = 8;

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));

/** The changes that lead from the saved choices to the wanted ones: [{ path, kinds }], null for "follows". */
export function changesBetween(saved, wanted) {
  const changes = [];
  for (const [path, kinds] of wanted) if (saved.get(path) !== kinds) changes.push({ path, kinds });
  for (const path of saved.keys()) if (!wanted.has(path)) changes.push({ path, kinds: null });
  return changes;
}

/**
 * Opens the screen. `ctx`: choices() (the saved ones, [{ path, kinds }]), entries() (folders and pages,
 * also the ones that are not here), preview(changes), save(changes), usage() (the storage report),
 * paired() (whether there is another device), logProblem, onLeave.
 */
export async function openKeepSettings(ctx) {
  const t = strings.offline;
  let saved = new Map(ctx.choices().map((c) => [c.path, c.kinds]));
  let wanted = new Map(saved);
  const sizes = new Map();
  // Folders shown although they have no choice of their own: the top ones and the ones just added.
  const added = new Set();

  const body = make("div", "keep-settings");
  const result = report("keepResult");
  const save = button(t.save, () => void store(), { id: "keepSave", className: "primary" });
  save.hidden = true;
  const outcome = row(t.nothingChanged, save, { hint: t.onlyCopies });
  outcome.id = "keepOutcome";
  const words = outcome.querySelector(".setting-label");

  let asked = 0;
  async function paintOutcome() {
    const changes = changesBetween(saved, wanted);
    const mine = (asked += 1);
    save.hidden = !changes.length;
    if (!changes.length) {
      words.textContent = t.nothingChanged;
      return;
    }
    words.textContent = t.working;
    try {
      const would = await ctx.preview(changes);
      if (mine !== asked) return;
      const parts = [];
      if (would.freeBytes) parts.push(fill(t.frees, { size: sizeText(would.freeBytes) }));
      if (would.bringBytes) parts.push(fill(t.brings, { size: sizeText(would.bringBytes) }));
      words.textContent = parts.length ? parts.join(". ") : t.noRoom;
      outcome.hint(would.stays ? `${t.onlyCopies} ${fill(t.onlyHere, { count: would.stays })}` : t.onlyCopies);
    } catch (error) {
      ctx.logProblem("working out what would be freed failed", error);
      if (mine === asked) words.textContent = t.unknownOutcome;
    }
  }

  async function store() {
    save.disabled = true;
    result.textContent = t.working;
    try {
      result.textContent = await ctx.save(changesBetween(saved, wanted));
      saved = new Map(ctx.choices().map((c) => [c.path, c.kinds]));
      wanted = new Map(saved);
      outcome.hint(t.onlyCopies);
    } catch (error) {
      ctx.logProblem("saving what this device keeps failed", error);
      result.textContent = t.saveFailed;
    }
    save.disabled = false;
    draw();
    void readSizes();
  }

  const set = (path, kinds) => {
    if (kinds === null) wanted.delete(path);
    else wanted.set(path, kinds);
    result.textContent = "";
    void paintOutcome();
  };

  // The four switches for `path`; "" is the whole notes folder.
  function kindRows(path, name) {
    return KINDS.map((kind) => toggle(name ? `${name}: ${t.kindNames[kind]}` : t.kinds[kind], kindSet(wanted.get(path) ?? ALL).has(kind), (on) => {
      const now = kindSet(wanted.get(path) ?? ALL);
      if (on) now.add(kind);
      else now.delete(kind);
      const letters = kindLetters(now);
      // The whole folder keeping everything is how every device starts: that needs no choice.
      set(path, path === "" && letters === ALL && !saved.has("") ? null : letters);
    }, { id: path ? undefined : `keep-${kind}` }));
  }

  // The folders with a row: the top ones, those with a choice, and those just added.
  function places() {
    const top = ctx.entries().filter((e) => e.kind === "folder" && !e.path.includes("/")).map((e) => e.path);
    return [...new Set([...top, ...[...wanted.keys()].filter(Boolean), ...added])].sort((a, b) => a.localeCompare(b));
  }

  const chosenByHand = new Set();
  function placeRows(path) {
    const inside = path.includes("/");
    const own = wanted.get(path);
    const value = own === undefined ? SAME : chosenByHand.has(path) || !WAYS.includes(own) ? OWN : own;
    const name = path.split("/").pop().replace(/\.md$/i, "");
    const line = choice(name, [[SAME, inside ? t.sameAbove : t.sameAll], ...WAYS.map((way) => [way, t.ways[way]]), [OWN, t.ways.own]], value, (picked) => {
      chosenByHand.delete(path);
      if (picked === SAME) set(path, null);
      else if (picked === OWN) {
        chosenByHand.add(path);
        set(path, wanted.get(path) ?? ALL);
      } else set(path, picked);
      draw(path);
    }, { state: sizes.has(path) ? sizeText(sizes.get(path)) : "", hint: inside ? fill(t.inFolder, { folder: path.slice(0, path.lastIndexOf("/")) }) : "" });
    line.dataset.path = path;
    return value === OWN ? [line, ...kindRows(path, name)] : [line];
  }

  const finder = make("div", "keep-finder");
  finder.hidden = true;
  const find = button(t.addPlace, () => {
    finder.hidden = !finder.hidden;
    if (!finder.hidden) finder.querySelector("input").focus();
  }, { id: "keepAdd" });
  function drawFinder() {
    const input = make("input");
    input.type = "text";
    input.id = "keepFind";
    input.autocomplete = "off";
    input.maxLength = 100;
    input.placeholder = t.addPlaceHint;
    input.setAttribute("aria-label", t.addPlaceHint);
    const found = make("div", "keep-found");
    input.addEventListener("input", () => {
      const wantedName = input.value.trim().toLowerCase();
      const there = new Set(places());
      const hits = wantedName ? ctx.entries().filter((e) => !there.has(e.path) && e.path.toLowerCase().includes(wantedName)).slice(0, MATCHES) : [];
      found.replaceChildren(...hits.map((entry) => button(entry.path.replace(/\.md$/i, ""), () => {
        added.add(entry.path);
        finder.hidden = true;
        draw(entry.path);
      })));
      if (wantedName && !hits.length) found.append(make("p", "setting-hint", t.noPlace));
    });
    finder.replaceChildren(input, found);
  }

  function draw(focus) {
    drawFinder();
    body.replaceChildren(
      section(t.allFolders, kindRows("", "")),
      section(t.perFolder, [finder, ...places().flatMap(placeRows)], { press: find }),
      section("", [outcome, result]),
    );
    if (focus) body.querySelector(`[data-path="${CSS.escape(focus)}"] select`)?.focus();
    void paintOutcome();
  }

  async function readSizes() {
    try {
      const usage = await ctx.usage();
      for (const folder of usage.folders) sizes.set(folder.path, folder.bytes.reduce((a, b) => a + b, 0));
      for (const line of body.querySelectorAll("[data-path]")) line.state(sizes.has(line.dataset.path) ? sizeText(sizes.get(line.dataset.path)) : "");
    } catch (error) {
      ctx.logProblem("counting storage failed", error);
    }
  }

  openSettingsPage({ title: t.titleWhole, lead: t.leadWhole, content: [body], onLeave: ctx.onLeave });
  // With no other device nothing can be removed, so a choice would do nothing. Choices made before
  // are still shown, so they can be taken back.
  if (!saved.size && !(await ctx.paired())) {
    body.replaceChildren(section("", [row(t.noDevices, null, { hint: t.noDevicesHint })]));
    return;
  }
  draw();
  void readSizes();
}
