// The Statistics box: today, this week against last week, the writing streak when it is switched on, a heat map of
// the last half year and the hours of the day. It only draws what statsrules.js works out. Every sentence
// comes from strings.js; colours come from the theme, as solid colours only.

import { HEAT_LEVELS, heatMap, hoursChart, streak, todaySummary, weekCompare } from "./statsrules.js";
import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

function figure(label, value) {
  const box = make("div", "stat-figure");
  box.append(make("span", "stat-value", String(value)), make("span", "stat-label", label));
  return box;
}

function section(title) {
  const box = make("section", "stat-section");
  box.append(make("h3", "stat-title", title));
  return box;
}

/**
 * Opens the box in `dialog`. `stats()` gives the counted numbers now, `today()` the day as "2026-12-12" and
 * `clear()` forgets every number.
 */
export function openStats(dialog, { stats, today, clear }) {
  const t = strings.stats;
  const body = make("div", "stats-body");

  function draw() {
    const s = stats();
    const iso = today();
    body.replaceChildren();

    const day = todaySummary(s, iso);
    const now = section(t.today);
    const row = make("div", "stat-row");
    row.append(figure(t.words, day.words), figure(t.activeHours, day.activeHours), figure(t.busiestHour, day.busiestHour === null ? t.none : `${String(day.busiestHour).padStart(2, "0")}:00`));
    now.append(row);
    body.append(now);

    const week = weekCompare(s, iso);
    const compare = section(t.week);
    const sign = week.change > 0 ? "+" : "";
    const wrow = make("div", "stat-row");
    wrow.append(figure(t.thisWeek, week.thisWeek), figure(t.lastWeek, week.lastWeek), figure(t.difference, `${sign}${week.change}`));
    compare.append(wrow);
    body.append(compare);

    if (s.streak) {
      const run = section(t.streak);
      run.append(make("p", "stat-line", fill(t.streakDays, { count: streak(s, iso) })));
      body.append(run);
    }

    // Each day is a small square; its level says how much was written, and its label gives the date and the words
    // so the picture is not the only way to read it.
    const heat = section(t.heat);
    const grid = make("div", "heat-grid");
    grid.setAttribute("role", "img");
    grid.setAttribute("aria-label", t.heatLabel);
    for (const week of heatMap(s, iso)) {
      const column = make("div", "heat-week");
      for (const cell of week) {
        const square = make("span", "heat-cell");
        if (cell) {
          square.dataset.level = String(cell.level);
          square.title = fill(t.cell, { date: cell.iso, count: cell.words });
        } else square.dataset.level = "none";
        column.append(square);
      }
      grid.append(column);
    }
    heat.append(grid, make("p", "setting-hint", fill(t.heatHint, { levels: HEAT_LEVELS })));
    body.append(heat);

    const hours = hoursChart(s, iso);
    const most = Math.max(1, ...hours);
    const chart = section(t.hours);
    const bars = make("div", "hour-chart");
    bars.setAttribute("role", "img");
    bars.setAttribute("aria-label", t.hoursLabel);
    hours.forEach((count, hour) => {
      const bar = make("span", "hour-bar");
      bar.style.height = `${Math.round((count / most) * 100)}%`;
      bar.title = fill(t.hourCell, { hour: String(hour).padStart(2, "0"), count });
      bars.append(bar);
    });
    const axis = make("div", "hour-axis");
    for (const hour of ["00", "06", "12", "18", "23"]) axis.append(make("span", "", hour));
    chart.append(bars, axis);
    body.append(chart);
  }

  const wipe = make("button", "", t.clear);
  wipe.type = "button";
  let asked = false;
  wipe.addEventListener("click", async () => {
    if (!asked) {
      asked = true;
      wipe.textContent = t.clearAsk;
      return;
    }
    await clear();
    asked = false;
    wipe.textContent = t.clear;
    draw();
  });
  const close = make("button", "primary", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  const foot = make("div", "dialog-actions");
  foot.append(wipe, close);
  dialog.classList.add("stats-dialog");
  dialog.replaceChildren(make("h2", "", t.title), make("p", "setting-hint", t.hint), body, foot);
  draw();
  if (!dialog.open) dialog.showModal();
}
