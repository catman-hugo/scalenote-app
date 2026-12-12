// The Graph box: every page as a dot and every link as a line, or just the pages around the open one. Dots open
// their page. It only draws what graphrules.js works out. Every sentence comes from strings.js; colours come
// from the theme, solid only.

import { buildGraph, layoutGraph, mostConnected, neighbourhood } from "./graphrules.js";
import { strings } from "./strings.js";

const SVG = "http://www.w3.org/2000/svg";
const WIDTH = 800;
const HEIGHT = 520;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function shape(tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

/**
 * Opens the box in `dialog`. `load()` gives the pages as [{ path, text }], `current()` the open page's path or
 * null, and `open(path)` opens a page.
 */
export async function openGraph(dialog, { load, current, open }) {
  const t = strings.graph;
  const status = make("p", "setting-hint graph-status", t.loading);
  status.setAttribute("role", "status");
  const holder = make("div", "graph-holder");
  const list = make("ul", "graph-top");
  list.setAttribute("aria-label", t.topLabel);
  const scope = make("select");
  scope.setAttribute("aria-label", t.scope);
  for (const [value, text] of [["all", t.all], ["around", t.around]]) {
    const option = make("option", "", text);
    option.value = value;
    scope.append(option);
  }
  const close = make("button", "primary", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  const foot = make("div", "dialog-actions");
  foot.append(close);
  const controls = make("div", "graph-controls");
  controls.append(scope);
  dialog.classList.add("graph-dialog");
  dialog.replaceChildren(make("h2", "", t.title), make("p", "setting-hint", t.hint), controls, status, holder, list, foot);
  if (!dialog.open) dialog.showModal();

  let whole;
  try {
    whole = buildGraph(await load());
  } catch {
    status.textContent = t.failed;
    return;
  }
  const here = current();
  scope.value = "all";
  scope.querySelector('option[value="around"]').disabled = !here || !whole.nodes.some((n) => n.path === here);

  function draw() {
    const graph = scope.value === "around" && here ? neighbourhood(whole, here, 2) : whole;
    holder.replaceChildren();
    list.replaceChildren();
    if (!graph.nodes.length) {
      status.textContent = t.empty;
      return;
    }
    status.textContent = fill(t.summary, { pages: graph.nodes.length, links: graph.edges.length }) + (graph.left ? ` ${fill(t.left, { count: graph.left })}` : "");
    const spots = layoutGraph(graph, { width: WIDTH, height: HEIGHT, margin: 44 });
    const svg = shape("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, class: "graph-svg", role: "group", "aria-label": t.label });
    for (const edge of graph.edges) {
      const a = spots.get(edge.from);
      const b = spots.get(edge.to);
      svg.append(shape("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "graph-line" }));
    }
    // Names are written beside the dots only when there is room: a small graph, a well connected page or the open page.
    const named = graph.nodes.length <= 60;
    for (const node of graph.nodes) {
      const spot = spots.get(node.path);
      const dot = shape("g", { class: "graph-node", tabindex: 0, role: "button", "aria-label": node.title, transform: `translate(${spot.x} ${spot.y})` });
      if (node.path === here) dot.setAttribute("data-current", "true");
      dot.append(shape("circle", { r: 6 + Math.min(10, node.degree), class: "graph-dot" }), shape("title", {}));
      dot.lastChild.textContent = node.path;
      if (named || node.degree >= 3 || node.path === here) {
        const label = shape("text", { x: 0, y: -(12 + Math.min(10, node.degree)), "text-anchor": "middle", class: "graph-label" });
        label.textContent = node.title;
        dot.append(label);
      }
      const go = () => {
        dialog.close();
        open(node.path);
      };
      dot.addEventListener("click", go);
      dot.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          go();
        }
      });
      svg.append(dot);
    }
    holder.append(svg);
    // The same pages as a list, for reading with a screen reader or without the picture.
    for (const node of mostConnected(graph)) {
      const row = make("li");
      const button = make("button", "graph-link", fill(t.row, { title: node.title, count: node.degree }));
      button.type = "button";
      button.addEventListener("click", () => {
        dialog.close();
        open(node.path);
      });
      row.append(button);
      list.append(row);
    }
  }
  scope.addEventListener("change", draw);
  draw();
}
