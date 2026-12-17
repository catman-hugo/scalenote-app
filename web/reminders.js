// Hands the reminders to the computer or phone (the screen-free rules are in reminderrules.js).
//
// Nothing here runs until reminders are switched on. The list for the next days is worked out
// again whenever something may have changed (start-up, an event saved, the settings, the window
// coming back, and every few minutes), and the program or phone shows each one at its time.
//
// A computer that was off or asleep at the time of a reminder shows it late, when the program
// starts again, if the event has not begun. Android needs no such step: its alarm system holds
// each reminder itself, and shows a missed one when the phone wakes up.

import { clock } from "./regionalnow.js";
import { normalizeReminders, pendingReminders, splitMissed } from "./reminderrules.js";
import { strings } from "./strings.js";

const STORAGE = "scalenote.reminders";
const MAX_SEEN = 300;
const EVERY_MS = 10 * 60 * 1000;

const onAndroid = () => /Android/i.test(navigator.userAgent || "");

function readMemory() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || "{}");
    const seen = Array.isArray(saved.seen) ? saved.seen.filter((key) => typeof key === "string").slice(-MAX_SEEN) : [];
    return { lastRun: Number.isFinite(saved.lastRun) ? saved.lastRun : 0, seen: new Set(seen) };
  } catch {
    return { lastRun: 0, seen: new Set() };
  }
}

function writeMemory(memory) {
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ lastRun: memory.lastRun, seen: [...memory.seen].slice(-MAX_SEEN) }));
  } catch {
    // Without storage a restart may show a reminder twice; that is all.
  }
}

/** What the notification says. With the app lock on, no event title is put in a notification. */
export function reminderText(item, hideTitle) {
  const t = strings.reminder;
  if (hideTitle) return { title: t.title, body: t.hidden };
  const time = item.allDay ? "" : clock(item.time);
  let body;
  if (item.allDay) body = item.place ? t.allDayAt.replace("{place}", item.place) : t.allDay;
  else body = (item.place ? t.startsAt.replace("{place}", item.place) : t.starts).replace("{time}", time);
  return { title: item.title || t.title, body };
}

/**
 * `backend` has remindersSet and onReminderShown, plus lockStatus; `loadEvents()` gives every
 * event, own and from internet calendars; `settings()` gives the saved reminder settings and
 * whether the calendar is on.
 */
export function createReminders({ backend, loadEvents, settings, now = () => Date.now() }) {
  const memory = readMemory();
  let timer = null;
  let stopListening = null;
  let busy = false;
  let again = false;
  let wasOn = false;

  const remember = (key) => {
    memory.seen.add(key);
    writeMemory(memory);
  };

  async function work() {
    const { calendar, reminders } = settings();
    const config = normalizeReminders(reminders);
    if (!calendar || !config.on) {
      // Switched off: whatever was handed over before is taken back.
      if (wasOn) await backend.remindersSet([]);
      wasOn = false;
      return;
    }
    wasOn = true;
    const current = now();
    const pending = pendingReminders(await loadEvents(), current, config);
    const { coming, missed } = splitMissed(pending, current, memory.lastRun, memory.seen);
    let hideTitle = false;
    try {
      hideTitle = Boolean((await backend.lockStatus())?.enabled);
    } catch {
      hideTitle = true;
    }
    const toItem = (item, at) => ({ id: item.key, at, ...reminderText(item, hideTitle) });
    const list = coming.map((item) => toItem(item, item.at));
    // Late ones go out at once; on Android the phone showed them already.
    if (!onAndroid() && memory.lastRun > 0) for (const item of missed) list.push(toItem(item, current));
    await backend.remindersSet(list);
    memory.lastRun = current;
    writeMemory(memory);
  }

  // One run at a time; a request that comes in during a run makes one more run afterwards.
  async function refresh() {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        await work();
      } while (again);
    } catch (error) {
      console.error("reminders could not be updated", error);
    } finally {
      busy = false;
    }
  }

  return {
    refresh,
    async start() {
      stopListening = await backend.onReminderShown(remember);
      timer = setInterval(() => void refresh(), EVERY_MS);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) void refresh();
      });
      await refresh();
    },
    stop() {
      clearInterval(timer);
      if (typeof stopListening === "function") stopListening();
    },
  };
}
