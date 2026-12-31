// What is on each tab of Settings. Every row is one of the parts in settingparts.js, and every sentence
// comes from strings.js. main.js gives what a setting changes in the app (`ctx`); the larger screens have
// files of their own (buttonsettings.js, keepsettings.js, calendarsettings.js, thememaker.js, syncpairing.js).
//
// Where a new setting goes: an extra part of the app gets one switch on Features and, if it has settings
// of its own, a tab or a screen that is only there while it is on. What most people never need goes in a
// folded section at the bottom of its tab.

import { DARK_THEMES, EDITOR_WIDTHS, FONT_SIZES, LIGHT_THEMES, SIDEBAR_MAX, SIDEBAR_MIN, SIDEBAR_STEP, ZOOMS, modeOf, normalizeAppearance, pickMode } from "./appearance.js";
import { lockSettingsRows } from "./applock.js";
import { backend, BackendError } from "./backend.js";
import { openButtonSettings, shownText } from "./buttonsettings.js";
import { calendarSettings, reminderRows } from "./calendarsettings.js";
import { WIDGETS, normalizeHome, setWidget } from "./homerules.js";
import { openKeepSettings } from "./keepsettings.js";
import { POSITIONS, normalizeLayout } from "./layoutrules.js";
import { choiceFor, withMissing } from "./offlinerules.js";
import { PEN_KEY_ACTIONS, PEN_KEY_SETTINGS, cleanPenKey } from "./penkeys.js";
import { DATE_FORMATS, TIME_FORMATS, WEEK_STARTS, normalizeRegional } from "./regionalrules.js";
import { action, action2, button, choice, door, make, report, row, section, segments, toggle } from "./settingparts.js";
import { goToSettingsTab, openSettingsPage, refreshSettingsTabs } from "./settings.js";
import { shortcutTables } from "./shortcuts.js";
import { KEEP_CHOICES, cleanKeepDays } from "./startrules.js";
import { normalizeStats } from "./statsrules.js";
import { storageSections } from "./storagepanel.js";
import { strings } from "./strings.js";
import { pairingSections, privacyLines } from "./syncpairing.js";
import { themeMaker } from "./thememaker.js";
import { whenText } from "./whentext.js";

export const PEN_BUTTONS = ["erase", "select", "none"];
export const CANVAS_EDGES = ["open", "topLeft"];
export const OPEN_IN = ["text", "canvas", "split"];

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key]));
const named = (values, names) => values.map((value) => [value, names[value]]);
// Backups carry their time in UTC ("2026-12-03 09:15:00", or without the seconds).
const backupTime = (when) => whenText(/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(when) ? `${when.replace(" ", "T")}Z` : when);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const paragraph = (text) => make("p", "setting-hint", text);

/** The groups of tabs for openSettings (settings.js). */
export function settingsGroups(ctx) {
  const { app, isAndroid, saveSettings, logProblem, errorText } = ctx;
  const s = strings.settings;
  const d = s.device;
  // Saves one setting; `clean` refuses anything that is not allowed.
  const keep = (key, clean = (v) => v) => (value) => {
    app.settings[key] = clean(value);
    void saveSettings();
  };
  const look = () => ctx.look();
  const changeLook = (patch) => ctx.changeLook(patch);

  // ---------- Look ----------

  function lookTab() {
    const box = make("div", "settings-part");
    const draw = () => {
      const a = normalizeAppearance(look());
      const themes = (names, kind) => [...names.map((name) => [name, s.themes[name]]), ...a.customThemes.filter((t) => t.kind === kind).map((t) => [t.id, t.name || s.maker.defaultName])];
      // A theme is chosen for its kind. The page only changes at once when that kind is on show; with the
      // other mode chosen it waits until that mode is used.
      const pick = (kind) => (name) => {
        const patch = { [`${kind}Theme`]: name };
        if (modeOf(look()) === kind) patch.theme = name;
        changeLook(patch);
      };
      box.replaceChildren(
        section(s.theme, [
          segments(s.mode, named(["auto", "light", "dark"], s.modes), modeOf(a), (mode) => changeLook(pickMode(look(), mode)), { id: "themeMode", hint: isAndroid ? s.modeHintPhone : s.modeHint }),
          choice(s.lightTheme, themes(LIGHT_THEMES, "light"), a.lightTheme, pick("light"), { id: "lightTheme" }),
          choice(s.darkTheme, themes(DARK_THEMES, "dark"), a.darkTheme, pick("dark"), { id: "darkTheme" }),
          door(s.ownThemes, () => openSettingsPage({ title: s.ownThemes, content: [section("", [themeMaker(look, changeLook, () => {})])], onLeave: draw }), { id: "ownThemes", hint: s.ownThemesHint }),
        ]),
        section(s.size, [
          choice(s.fontSize, named(FONT_SIZES, s.fontSizes), a.fontSize, (v) => changeLook({ fontSize: Number(v) }), { id: "fontSize" }),
          segments(s.editorWidth, named(Object.keys(EDITOR_WIDTHS), s.editorWidths), a.editorWidth, (v) => changeLook({ editorWidth: v }), { id: "editorWidth" }),
          choice(s.zoom, ZOOMS.map((n) => [n, `${n}%`]), a.zoom, (v) => changeLook({ zoom: Number(v) }), { id: "zoomSize", hint: isAndroid ? "" : s.zoomHint }),
        ]),
      );
    };
    draw();
    return [box];
  }

  // ---------- Layout ----------

  // Whether a button exists now: the one of a feature that is off does not.
  const there = {
    top: () => true,
    keys: () => true,
    side: (id) => ({
      openHome: normalizeHome(app.settings.home).on, openStudy: app.settings.study, openDaily: app.settings.dailyNotes, openTemplates: app.settings.templates,
      openCalendar: app.settings.calendar, openStats: normalizeStats(app.settings.stats).on, openGraph: app.settings.graphView,
      // Only there while something is archived.
      openArchive: app.archived.size > 0,
    })[id] !== false,
  };

  function layoutTab() {
    const box = make("div", "settings-part");
    const layout = () => normalizeLayout(look().layout);
    const change = (patch) => changeLook({ layout: { ...layout(), ...patch } });
    const draw = () => {
      const bar = (id, name) => {
        const line = door(name, () => openButtonSettings(id, { state: look, change: changeLook, there: there[id], onLeave: draw }), { id: `buttons-${id}`, hint: s.layout.chooseHint, state: shownText(layout(), id, there[id]) });
        line.dataset.words = layout()[id].order.map((item) => s.layout.items[item]).join(" ");
        return line;
      };
      const slider = make("input");
      slider.type = "range";
      slider.id = "sidebarWidth";
      slider.min = String(SIDEBAR_MIN);
      slider.max = String(SIDEBAR_MAX);
      slider.step = String(SIDEBAR_STEP);
      slider.value = String(look().sidebarWidth);
      slider.addEventListener("input", () => changeLook({ sidebarWidth: Number(slider.value) }));
      box.replaceChildren(section(s.layout.bars, [
        segments(s.layout.position, named(POSITIONS, s.layout.positions), layout().toolbarPosition, (v) => change({ toolbarPosition: v }), { id: "toolbarPosition" }),
        bar("top", s.layout.titles.top),
        bar("side", s.layout.titles.side),
        row(s.sidebarWidth, slider),
      ]));
      if (isAndroid) {
        box.append(section(s.layout.keyboard, [
          toggle(s.layout.keyRow, layout().keyRow, (on) => {
            change({ keyRow: on });
            draw();
          }, { id: "keyRowOn" }),
          layout().keyRow ? bar("keys", s.layout.titles.keys) : null,
        ]));
      }
    };
    layoutTab.redraw = draw;
    draw();
    return [box];
  }

  // ---------- Writing ----------

  function writingTab() {
    const regional = () => normalizeRegional(app.settings.regional);
    const setRegional = (patch) => ctx.setRegional({ ...regional(), ...patch });
    const r = s.regional;
    return [
      section(s.typing, [
        choice(s.openIn, named(OPEN_IN, s.openInOptions), app.settings.openIn, keep("openIn", (v) => (OPEN_IN.includes(v) ? v : "text")), { id: "openIn" }),
        toggle(s.smartTyping, app.settings.smartTyping, keep("smartTyping"), { id: "smartTyping", hint: s.smartTypingHint }),
        toggle(s.tagSuggest, app.settings.tagSuggest, ctx.setTagSuggest, { id: "tagSuggest", hint: s.tagSuggestHint }),
      ]),
      section(s.dates, [
        choice(r.dateFormat, named(DATE_FORMATS, r.dateFormats), regional().dateFormat, (dateFormat) => setRegional({ dateFormat }), { id: "dateFormat" }),
        segments(r.timeFormat, named(TIME_FORMATS, r.timeFormats), regional().timeFormat, (timeFormat) => setRegional({ timeFormat }), { id: "timeFormat" }),
        choice(r.weekStart, named(Object.keys(WEEK_STARTS), r.weekStarts), regional().weekStart, (weekStart) => setRegional({ weekStart }), { id: "weekStart" }),
      ]),
    ];
  }

  // ---------- Drawing ----------

  function drawingTab() {
    const penChoice = (key, name, hint) => choice(name, named(PEN_BUTTONS, s.penButtonOptions), app.settings[key], keep(key, (v) => (PEN_BUTTONS.includes(v) ? v : "erase")), { id: key, hint });
    return [
      section(s.canvas, [
        toggle(s.snapShapes, app.settings.snapShapes, keep("snapShapes"), { id: "snapShapes", hint: s.snapShapesHint }),
        choice(s.canvasEdge, named(CANVAS_EDGES, s.canvasEdgeOptions), app.settings.canvasEdge, (v) => {
          keep("canvasEdge", (e) => (CANVAS_EDGES.includes(e) ? e : "open"))(v);
          app.canvasView?.redraw();
        }, { id: "canvasEdge" }),
        toggle(s.pictureInk, app.settings.pictureInk, (on) => {
          keep("pictureInk")(on);
          app.ink?.refresh();
        }, { id: "pictureInk", hint: s.pictureInkHint }),
      ]),
      section(s.pen, [
        penChoice("penButton", s.penButton, s.penButtonHint),
        penChoice("penEraser", s.penEraser, s.penEraserHint),
        action(s.penTest, s.openIt, () => ctx.openPenTest(), { id: "penTest", hint: s.penTestHint }),
      ]),
      section(s.advanced, Object.entries(PEN_KEY_SETTINGS).map(([key, name]) => choice(s.penKeyLabels[key], named(PEN_KEY_ACTIONS, s.penKeyOptions), app.settings[name], keep(name, cleanPenKey), { id: name })), { fold: true, lead: s.penKeyHint }),
    ];
  }

  // ---------- Features ----------

  // A feature that was switched on or off: its button, its tab and the list of buttons follow.
  function featureChanged(line, on) {
    ctx.featuresChanged();
    refreshSettingsTabs();
    layoutTab.redraw?.();
    if (line.gear) line.gear.hidden = !on;
  }

  // `settings` opens what the feature can be set to; it only shows while the feature is on.
  function feature(name, hint, picture, id, on, change, settings) {
    const line = toggle(name, on, async (now, box) => {
      await change(now, box);
      featureChanged(line, now);
    }, { id, hint, picture });
    if (settings) {
      line.gear = button(s.features.settings, settings, { className: "link-button setting-gear" });
      line.gear.setAttribute("aria-label", fill(s.features.settingsOf, { name }));
      line.gear.hidden = !on;
      line.insertBefore(line.gear, line.box);
    }
    return line;
  }

  function homePage() {
    const home = normalizeHome(app.settings.home);
    openSettingsPage({ title: s.home.on, lead: s.home.hint, content: [
      section("", WIDGETS.map((id) => toggle(s.home.widgets[id], home.widgets[id], (on) => ctx.setHome(setWidget(app.settings.home, id, on)), { id: `widget-${id}` }))),
    ] });
  }

  function statsPage() {
    const set = (patch) => {
      app.settings.stats = normalizeStats({ ...app.settings.stats, ...patch });
      void saveSettings();
    };
    openSettingsPage({ title: s.stats.on, lead: s.stats.hint, content: [
      section("", [toggle(s.stats.streak, normalizeStats(app.settings.stats).streak, (streak) => set({ streak }), { id: "statsStreak" })]),
    ] });
  }

  function featuresTab() {
    const f = s.features;
    const simple = (key) => async (on) => {
      app.settings[key] = on;
      await saveSettings();
    };
    return [
      section(f.notes, [
        feature(strings.calendar.setting, f.calendarHint, "calendar", "calendarOn", app.settings.calendar, (on) => ctx.setCalendar(on), () => goToSettingsTab("calendar")),
        feature(strings.daily.setting, f.dailyHint, "today", "dailyOn", app.settings.dailyNotes, simple("dailyNotes")),
        feature(strings.templates.setting, f.templatesHint, "template", "templatesOn", app.settings.templates, simple("templates")),
        feature(s.home.on, f.homeHint, "home", "homeOn", normalizeHome(app.settings.home).on, (on) => ctx.setHome({ ...normalizeHome(app.settings.home), on }), homePage),
      ]),
      section(f.studying, [
        feature(strings.study.setting, f.studyHint, "cards", "studyOn", app.settings.study, simple("study")),
        feature(s.stats.on, f.statsHint, "stats", "statsOn", normalizeStats(app.settings.stats).on, async (on) => {
          app.settings.stats = normalizeStats({ ...app.settings.stats, on });
          await saveSettings();
        }, statsPage),
        feature(s.graph.on, s.graph.hint, "graph", "graphOn", app.settings.graphView, simple("graphView")),
      ]),
      ctx.assistantOffered()
        ? section(f.ai, [feature(strings.assistant.setting, isAndroid ? f.assistantHintPhone : f.assistantHint, "assistant", "aiEnabled", app.settings.aiEnabled, (on) => ctx.setAssistant(on), () => goToSettingsTab("assistant"))])
        : null,
    ].filter(Boolean);
  }

  // ---------- Calendar and Assistant (only while they are on) ----------

  function calendarTab() {
    const regional = () => normalizeRegional(app.settings.regional);
    return [
      section(s.calendarView, [toggle(s.regional.weekNumbers, regional().weekNumbers, (weekNumbers) => ctx.setRegional({ ...regional(), weekNumbers }), { id: "weekNumbersOn" })]),
      reminderRows({ get: () => app.settings.reminders, set: ctx.setReminders, ask: ctx.askReminders }),
      ...calendarSettings({ ...ctx.calendar, logProblem, when: whenText }),
    ];
  }

  function assistantTab() {
    const models = make("div", "ai-choose");
    models.id = "aiModels";
    void ctx.mountModels(models);
    return [models];
  }

  // ---------- Sync ----------

  function syncTab() {
    const status = report("syncStatus");
    const box = make("input", "switch");
    box.type = "checkbox";
    box.setAttribute("role", "switch");
    box.id = "syncEnabled";
    const name = make("input");
    name.type = "text";
    name.id = "syncName";
    name.maxLength = 40;
    name.autocomplete = "off";
    box.disabled = name.disabled = true;
    const show = (settings) => {
      box.checked = settings.enabled;
      name.value = settings.name;
    };
    const save = async (patch) => {
      try {
        show(await backend.setSyncSettings(patch));
        status.textContent = s.syncSaved;
      } catch (error) {
        logProblem("saving sync settings failed", error);
        status.textContent = s.syncFailed;
      }
    };
    box.addEventListener("change", () => save({ enabled: box.checked }));
    name.addEventListener("change", () => save({ name: name.value }));
    backend.getSyncSettings().then((settings) => {
      show(settings);
      box.disabled = name.disabled = false;
    }).catch((error) => {
      logProblem("reading sync settings failed", error);
      status.textContent = s.syncLoadFailed;
    });
    return [
      section(s.thisDeviceHeading, [row(s.syncOn, box, { hint: isAndroid ? s.androidSleepHint : s.syncOnHint }), row(s.syncName, name, { hint: s.syncNameHint }), status]),
      ...pairingSections(logProblem, { onVaultChanged: ctx.vaultChanged, wifi: ctx.wifi, when: whenText, people: peopleSection() }),
    ];
  }

  // Your name for sharing with other people (0.6.4), and whether people nearby may see it. The name is
  // the same on all your paired devices; finding is off until switched on.
  function peopleSection() {
    const t = strings.sharing;
    const name = make("input");
    name.type = "text";
    name.id = "accountName";
    name.maxLength = 40;
    name.autocomplete = "off";
    name.placeholder = t.accountPlaceholder;
    const findable = make("input", "switch");
    findable.type = "checkbox";
    findable.setAttribute("role", "switch");
    findable.id = "accountFindable";
    name.disabled = findable.disabled = true;
    const said = report("accountHint");
    const show = (account) => {
      name.value = account.name || "";
      findable.checked = Boolean(account.findable);
      findable.disabled = !account.name;
      name.disabled = false;
    };
    const run = async (work) => {
      try {
        show(await work());
        said.textContent = "";
      } catch (error) {
        logProblem("saving the account failed", error);
        said.textContent = errorText(error);
      }
    };
    name.addEventListener("change", () => run(() => backend.setAccountName(name.value)));
    findable.addEventListener("change", () => run(() => backend.setFindable(findable.checked)));
    backend.account().then(show).catch((error) => logProblem("reading the account failed", error));
    return section(t.accountHeading, [row(t.accountName, name, { hint: t.accountNameHint }), row(t.findable, findable, { hint: t.findableHint }), said]);
  }

  // ---------- Files ----------

  function filesTab() {
    const older = section(s.olderHeading, [
      choice(s.keepLabel, named(KEEP_CHOICES, s.keepOptions), app.settings.keepDays, keep("keepDays", (v) => cleanKeepDays(Number(v))), { id: "keepDays", hint: s.keepHint }),
      ...historyRows(),
    ]);
    return [ctx.linked ? ctx.linked.section() : null, isAndroid ? phoneBackup() : backupSection(), older, otherApps()].filter(Boolean);
  }

  function historyRows() {
    const result = report("historyResult");
    return [action2(s.historyHeading, s.historyButton, s.historyConfirm, async () => {
      try {
        await backend.historyClear();
        result.textContent = s.historyDone;
      } catch (error) {
        logProblem("clearing history failed", error);
        result.textContent = errorText(error);
      }
    }, { id: "historyClear", danger: true, hint: s.historyHint }), result];
  }

  // Backups of the whole vault as a folder beside it. Restoring takes two presses and never deletes
  // (see core/src/backup.rs).
  function backupSection() {
    const result = report("backupResult");
    const list = make("div");
    list.id = "backupList";
    const line = action(s.backupHeading, s.backupButton, async (press) => {
      press.disabled = true;
      result.textContent = s.backupWorking;
      try {
        const done = await backend.backupMake();
        result.textContent = fill(s.backupDone, done) + (done.skipped ? fill(s.backupSkipped, done) : "");
        await refresh();
      } catch (error) {
        logProblem("backup failed", error);
        result.textContent = errorText(error);
      }
      press.disabled = false;
    }, { id: "backupMake" });
    const paint = (backups) => {
      line.hint(backups.length ? fill(s.backupLast, { when: backupTime(backups[0].when) }) : s.backupNone);
      list.replaceChildren(...backups.map((backup) => action2(capital(backupTime(backup.when)), s.backupRestore, s.backupRestoreAsk, async ({ button: press }) => {
        press.disabled = true;
        try {
          const done = await backend.backupRestore(backup.name);
          result.textContent = fill(s.backupRestoreDone, done) + (done.skipped ? fill(s.backupRestoreSkipped, done) : "");
        } catch (error) {
          logProblem("backup restore failed", error);
          result.textContent = errorText(error);
        }
        press.disabled = false;
      })));
    };
    const refresh = async () => {
      try {
        paint(await backend.backupList());
      } catch (error) {
        logProblem("backup list failed", error);
        line.hint(errorText(error));
      }
    };
    void refresh();
    return section(s.backupSection, [line, list, result], { lead: s.backupHint });
  }

  // Android's backup (1.0.6): one .zip that the person keeps outside the app, because removing the app
  // removes the notes. The native side only copies the file (BackupBridge in patch-android.mjs).
  function phoneBackup() {
    const bridge = window.ScaleNoteBackup;
    if (!bridge) return null;
    const result = report("backupResult");
    const lastText = () => (app.settings.lastBackup ? fill(s.backupLast, { when: backupTime(app.settings.lastBackup) }) : s.backupNone);
    const choose = (start) => new Promise((done) => {
      window.__scalenoteBackup = done;
      start();
    });
    const lines = [];
    const job = (working, failed, work) => async () => {
      lines.forEach((line) => (line.button.disabled = true));
      result.textContent = working;
      try {
        await ctx.flush();
        result.textContent = await work();
      } catch (error) {
        logProblem("backup file failed", error);
        result.textContent = error instanceof BackendError && error.code === "unsupported_type" ? s.backupWrongFile : failed;
      } finally {
        lines.forEach((line) => (line.button.disabled = false));
      }
    };
    const stamp = () => new Date().toISOString().slice(0, 16).replace("T", " ");
    const save = action(s.backupHeading, s.backupSaveFile, job(s.backupWorking, s.backupFileFailed, async () => {
      const done = await backend.backupZipMake();
      const status = await choose(() => bridge.save(`ScaleNote ${stamp().replace(":", "-")}`));
      if (status === "cancelled") return "";
      if (status !== "saved") return s.backupFileFailed;
      app.settings.lastBackup = stamp();
      await saveSettings();
      save.hint(lastText());
      return fill(s.backupFileSaved, done) + (done.skipped ? fill(s.backupSkipped, done) : "");
    }), { id: "backupSaveFile", hint: lastText() });
    const open = action(s.backupPutBack, s.backupOpenFile, job(s.backupRestoring, s.backupRestoreFailed, async () => {
      const status = await choose(() => bridge.open());
      if (status === "cancelled") return "";
      if (status !== "opened") return s.backupRestoreFailed;
      const done = await backend.backupZipRestore();
      await ctx.reload();
      return fill(s.backupRestoreDone, done) + (done.skipped ? fill(s.backupRestoreSkipped, done) : "");
    }), { id: "backupOpenFile", hint: s.backupPutBackHint });
    lines.push(save, open);
    return section(s.backupSection, [save, open, result], { lead: s.backupFileHint });
  }

  function otherApps() {
    const t = strings.capture;
    const rows = [action(s.import.heading, s.import.button, () => ctx.openImport(), { id: "importOpen", hint: s.import.hint })];
    // The converted copy for Obsidian (see DECISIONS.md). Not offered on Android: the notes live in the
    // app's private storage there, so another app could not open a copy made beside them.
    if (!isAndroid) {
      const result = report("obsidianResult");
      rows.push(action(s.obsidianHeading, s.obsidianButton, async (press) => {
        press.disabled = true;
        result.textContent = s.obsidianWorking;
        try {
          const done = await backend.exportObsidianCopy();
          result.textContent = fill(s.obsidianDone, done) + (done.skipped ? fill(s.obsidianSkipped, done) : "");
        } catch (error) {
          logProblem("obsidian copy failed", error);
          result.textContent = errorText(error);
        }
        press.disabled = false;
      }, { id: "obsidianCopy", hint: s.obsidianHint }), result);
    }
    const folders = [...new Set(["Inbox", ...app.entries.filter((e) => e.kind === "folder").map((e) => e.path), app.settings.inboxFolder])];
    rows.push(choice(t.inboxLabel, folders.map((path) => [path, path]), app.settings.inboxFolder, keep("inboxFolder", ctx.cleanInboxFolder), { id: "inboxFolder", hint: t.inboxHint }));
    if (!isAndroid) {
      const said = report("shortcutResult");
      rows.push(toggle(t.shortcutLabel, app.settings.quickShortcut, async (wanted, box) => {
        said.textContent = "";
        try {
          await backend.shortcutSet(wanted);
          app.settings.quickShortcut = wanted;
          await saveSettings();
        } catch (error) {
          logProblem("shortcut change failed", error);
          box.checked = app.settings.quickShortcut;
          said.textContent = t.shortcutFailed;
        }
      }, { id: "quickShortcut", hint: t.shortcutHint }), said);
    }
    return section(s.otherApps, rows);
  }

  // ---------- Storage ----------

  function storageTab() {
    const said = () => {
      const t = strings.offline;
      const all = choiceFor(app.offline.choices, "").kinds;
      const own = app.offline.choices.filter((c) => c.path).length;
      if (all === "tdif" && !own) return t.keepsAll;
      return own ? fill(own === 1 ? t.ownOne : t.ownMany, { n: own }) : t.keepsPart;
    };
    const line = action(strings.offline.settingsLabel, strings.offline.settingsButton, () => openKeepSettings({
      choices: () => app.offline.choices,
      entries: () => withMissing(app.entries, app.offline.notHere),
      preview: (changes) => backend.previewOffline(changes),
      save: ctx.saveKeep,
      usage: () => backend.storageReport(),
      paired: async () => {
        try {
          return (await backend.syncStatus()).peers.some((peer) => !peer.reader);
        } catch (error) {
          // Not known: the choices are shown, since nothing is removed that another device lacks.
          logProblem("reading the sync status failed", error);
          return true;
        }
      },
      logProblem,
      onLeave: () => line.hint(said()),
    }), { id: "offlineWhole", hint: said() });
    return storageSections({ backend, logProblem, keepRow: line });
  }

  // ---------- This device ----------

  function deviceTab() {
    const start = [toggle(s.reopenLast, app.settings.reopenLast, keep("reopenLast"), { id: "reopenLast", hint: isAndroid ? s.reopenLastHint : "" })];
    if (!isAndroid) start.push(...computerRows());
    const lock = lockSettingsRows({
      settings: () => app.settings,
      save: (patch) => {
        Object.assign(app.settings, patch);
        void saveSettings();
      },
    });
    return [
      section(d.starting, start),
      section(strings.lock.heading, [lock]),
      section(d.reset, [action2(d.settings, s.reset, s.resetAsk, () => ctx.reset(), { id: "settingsReset", danger: true, hint: s.resetHint })]),
    ];
  }

  // The tray, the login list and the app menu. All are off until turned on. The tray switch is kept in
  // the settings and applied again at every start; the other two are the computer's own lists, so what
  // is shown is always what those lists say.
  function computerRows() {
    const said = report("trayResult");
    const tray = toggle(s.keepInTray, app.settings.keepInTray, async (wanted, box) => {
      said.textContent = "";
      try {
        await ctx.applyTray(wanted);
        app.settings.keepInTray = wanted;
        await saveSettings();
      } catch (error) {
        logProblem("tray change failed", error);
        box.checked = app.settings.keepInTray;
        said.textContent = s.trayFailed;
      }
    }, { id: "keepInTray", hint: s.keepInTrayHint });
    const login = toggle(s.openAtLogin, false, async (wanted, box) => {
      box.disabled = true;
      said.textContent = "";
      try {
        box.checked = await backend.autostartSet(wanted);
      } catch (error) {
        logProblem("login list change failed", error);
        box.checked = !wanted;
        said.textContent = s.loginFailed;
      }
      box.disabled = false;
    }, { id: "openAtLogin", hint: s.openAtLoginHint });
    login.box.disabled = true;
    backend.autostartGet().then((on) => {
      login.box.checked = on === true;
      login.box.disabled = false;
    }).catch((error) => {
      logProblem("login list unreadable", error);
      said.textContent = s.loginFailed;
    });
    const menu = toggle(s.appMenu, false, async (wanted, box) => {
      box.disabled = true;
      said.textContent = "";
      try {
        box.checked = (await backend.appMenuSet(wanted)) === "on";
      } catch (error) {
        logProblem("app menu change failed", error);
        box.checked = !wanted;
        said.textContent = s.appMenuFailed;
      }
      box.disabled = false;
    }, { id: "inAppMenu", hint: s.appMenuHint });
    menu.hidden = true;
    backend.appMenuStatus().then((state) => {
      menu.box.checked = state === "on";
      menu.hidden = state !== "on" && state !== "off";
    }).catch((error) => logProblem("app menu unreadable", error));
    return [login, tray, menu, said];
  }

  // ---------- Shortcuts ----------

  function shortcutsTab() {
    const t = strings.shortcuts;
    return [
      section("", [action(t.print, t.printButton, () => ctx.printShortcuts(), { id: "printShortcuts", hint: t.hint })]),
      ...shortcutTables().map((group) => {
        const table = group.querySelector("table");
        const lines = [...table.rows].map((line) => {
          const made = row(line.cells[0].textContent, line.cells[1].firstChild);
          made.classList.add("setting-key");
          return made;
        });
        return section(group.querySelector("h3").textContent, lines);
      }),
    ];
  }

  // ---------- About ----------

  function aboutTab() {
    const t = strings.about;
    const more = s.about;
    const page = (title, texts) => openSettingsPage({ title, content: [section("", texts.map(paragraph))] });
    const checkResult = report("updateResult");
    const actions = make("div", "setting-actions");
    const showRelease = (release) => {
      actions.replaceChildren();
      if (release) actions.append(...ctx.releaseButtons(release));
    };
    const version = action(fill(t.version, { version: ctx.version }), s.checkNow, async (press) => {
      press.disabled = true;
      checkResult.textContent = s.checking;
      showRelease(null);
      try {
        const release = await ctx.checkUpdates();
        checkResult.textContent = release ? fill(s.newVersion, { version: release.version }) : s.upToDate;
        showRelease(release);
      } catch (error) {
        ctx.logUpdateProblem(error);
        checkResult.textContent = s.checkFailed;
      }
      press.disabled = false;
    }, { id: "checkUpdates", hint: ctx.buildDate ? fill(t.built, { date: whenText(ctx.buildDate, { time: false }) }) : "" });
    version.querySelector(".setting-label").id = "aboutVersion";
    let copyReset = 0;
    const log = action(more.log, t.copyLog, async (press) => {
      let done = false;
      try {
        await navigator.clipboard.writeText(await backend.logTail());
        done = true;
      } catch (error) {
        logProblem("log copy failed", error);
      }
      // The answer shows on the button itself for a moment: a toast would sit behind Settings.
      press.textContent = done ? t.logCopied : t.logCopyFailed;
      clearTimeout(copyReset);
      copyReset = setTimeout(() => (press.textContent = t.copyLog), 2000);
    }, { id: "aboutCopyLog", hint: t.copyLogHint });
    const contacts = door(more.contacts, () => page(more.contacts, privacyLines()), { id: "aboutContacts", hint: more.contactsHint });
    contacts.dataset.words = privacyLines().join(" ");
    const privacy = door(more.privacyDoor, () => openSettingsPage({ title: more.privacyDoor, content: [
      ...s.securityCards.map((card) => section(card.title, [paragraph(card.text)])),
      section(more.syncing, [paragraph(s.syncNotYet), paragraph(s.syncRules)]),
    ] }), { id: "aboutPrivacy", hint: more.privacyHint });
    privacy.dataset.words = s.securityCards.map((card) => `${card.title} ${card.text}`).join(" ");
    return [
      section(more.updates, [
        version, checkResult, actions, ctx.installBar(),
        toggle(s.updates, app.settings.updates, keep("updates"), { id: "updatesOn", hint: s.updatesHint }),
        toggle(s.showWhatsNew, app.settings.showWhatsNew, keep("showWhatsNew"), { id: "showWhatsNew" }),
        action(t.whatsNew, s.openIt, () => ctx.showNotes(), { id: "aboutWhatsNew", hint: more.whatsNewHint }),
        action(more.allVersions, s.openIt, () => ctx.openReleases(), { id: "aboutAllChanges", hint: t.allChangesHint }),
      ]),
      section(more.privacy, [privacy, contacts]),
      // The licence's "Appropriate Legal Notices": the licence, no warranty, who started ScaleNote (an
      // additional term in NOTICE.md), and where the source is, which the AGPL asks a program used over
      // a network (the home server) to offer.
      section(more.more, [
        door(t.howMade, () => page(t.howMade, strings.disclosure.points), { id: "aboutHowMade", hint: more.howMadeHint }),
        action(t.licenceHeading, t.licenceButton, () => ctx.openSource(), { id: "aboutLicence", hint: `${t.licence} ${t.origin} ${t.licenceHint}` }),
        log,
      ]),
    ];
  }

  const tab = (id, sections, picture, when) => ({ id, icon: picture, title: s.tabs[id], lead: s.leads[id], when, sections });
  return [
    { name: s.groups.app, tabs: [tab("look", lookTab, "image"), tab("layout", layoutTab, "layout"), tab("writing", writingTab, "lines"), tab("drawing", drawingTab, "pen")] },
    { name: s.groups.extra, tabs: [
      tab("features", featuresTab, "features"),
      tab("calendar", calendarTab, "calendar", () => app.settings.calendar),
      { ...tab("assistant", assistantTab, "assistant", () => app.settings.aiEnabled && ctx.assistantOffered()), lead: isAndroid ? s.leads.assistantPhone : s.leads.assistant },
    ] },
    { name: s.groups.notes, tabs: [tab("sync", syncTab, "sync"), tab("files", filesTab, "folder"), tab("storage", storageTab, "archive")] },
    { name: s.groups.this, tabs: [
      tab("device", deviceTab, "device"),
      // A phone has no keyboard to use them with.
      ...(isAndroid && !window.matchMedia("(any-pointer: fine)").matches ? [] : [tab("shortcuts", shortcutsTab, "keyboard")]),
      tab("about", aboutTab, "about"),
    ] },
  ];
}
