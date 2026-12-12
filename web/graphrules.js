// The rules of the graph view: which pages link to which, which part of the graph to show, and where to
// put each page. Off until switched on in Settings; while it is off none of this is loaded.
//
// The links are found with the same rules as the editor and the "Linked from" list (wikilinkrules.js), so a link
// that works in a page is also a line in the graph. An image embed (![[…]]) is not a link between pages here.

import { createResolver, findWikilinks } from "./wikilinkrules.js";

// A graph of thousands of pages cannot be read or laid out on a phone, so the pages beyond this are left out and
// the view says so.
export const MAX_NODES = 400;
// Only the start of a page is searched for links, so one huge page cannot make the view slow.
export const MAX_TEXT = 200_000;

const titleOf = (path) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");

/**
 * `pages` is a list of { path, text }. Returns { nodes: [{ path, title, degree }], edges: [{ from, to }],
 * left } where `left` is how many pages were left out because of MAX_NODES. Each pair of pages has at most
 * one line, whichever way the links go, and a page linking to itself has none.
 */
export function buildGraph(pages) {
  const used = pages.slice(0, MAX_NODES);
  const resolver = createResolver(used.map((p) => p.path));
  const seen = new Set();
  const edges = [];
  for (const page of used) {
    for (const link of findWikilinks(String(page.text).slice(0, MAX_TEXT))) {
      if (link.embed) continue;
      const to = resolver.resolve(link.page, page.path);
      if (!to || to === page.path) continue;
      const key = page.path < to ? `${page.path}\n${to}` : `${to}\n${page.path}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ from: page.path, to });
    }
  }
  const degree = new Map(used.map((p) => [p.path, 0]));
  for (const edge of edges) {
    degree.set(edge.from, degree.get(edge.from) + 1);
    degree.set(edge.to, degree.get(edge.to) + 1);
  }
  return { nodes: used.map((p) => ({ path: p.path, title: titleOf(p.path), degree: degree.get(p.path) })), edges, left: Math.max(0, pages.length - used.length) };
}

/** The page `path` and the pages up to `depth` lines away from it (1 is its direct neighbours). */
export function neighbourhood(graph, path, depth = 1) {
  if (!graph.nodes.some((n) => n.path === path)) return { nodes: [], edges: [], left: graph.left };
  const near = new Map();
  for (const edge of graph.edges) {
    for (const [a, b] of [[edge.from, edge.to], [edge.to, edge.from]]) {
      if (!near.has(a)) near.set(a, []);
      near.get(a).push(b);
    }
  }
  const inside = new Set([path]);
  let frontier = [path];
  for (let step = 0; step < depth; step += 1) {
    const next = [];
    for (const p of frontier) for (const q of near.get(p) || []) if (!inside.has(q)) { inside.add(q); next.push(q); }
    frontier = next;
  }
  const nodes = graph.nodes.filter((n) => inside.has(n.path));
  const edges = graph.edges.filter((e) => inside.has(e.from) && inside.has(e.to));
  const degree = new Map(nodes.map((n) => [n.path, 0]));
  for (const e of edges) { degree.set(e.from, degree.get(e.from) + 1); degree.set(e.to, degree.get(e.to) + 1); }
  return { nodes: nodes.map((n) => ({ ...n, degree: degree.get(n.path) })), edges, left: graph.left };
}

/** The pages with the most lines, most first, then by title. */
export function mostConnected(graph, count = 10) {
  return [...graph.nodes].filter((n) => n.degree > 0).sort((a, b) => b.degree - a.degree || a.title.localeCompare(b.title)).slice(0, count);
}

// A small fixed-seed generator, so the same graph is always drawn the same way.
function random(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Where to put each page: pages that link pull together and every pair pushes apart (the Fruchterman and
 * Reingold way), for a fixed number of steps so it always ends. Returns Map path -> { x, y } inside a box
 * of `width` by `height` with `margin` kept free.
 */
export function layoutGraph(graph, { width = 800, height = 520, margin = 24, steps = 150, seed = 7 } = {}) {
  const rand = random(seed);
  const n = graph.nodes.length;
  const spots = new Map();
  if (!n) return spots;
  const x = graph.nodes.map(() => margin + rand() * (width - 2 * margin));
  const y = graph.nodes.map(() => margin + rand() * (height - 2 * margin));
  const index = new Map(graph.nodes.map((node, i) => [node.path, i]));
  const lines = graph.edges.map((e) => [index.get(e.from), index.get(e.to)]);
  const k = Math.sqrt(((width - 2 * margin) * (height - 2 * margin)) / n);
  let heat = Math.min(width, height) / 8;
  for (let step = 0; step < steps; step += 1) {
    const dx = new Array(n).fill(0);
    const dy = new Array(n).fill(0);
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        let ex = x[i] - x[j];
        let ey = y[i] - y[j];
        let d = Math.hypot(ex, ey);
        if (d < 0.01) { ex = rand() - 0.5; ey = rand() - 0.5; d = Math.hypot(ex, ey) || 0.01; }
        const push = (k * k) / d;
        dx[i] += (ex / d) * push; dy[i] += (ey / d) * push;
        dx[j] -= (ex / d) * push; dy[j] -= (ey / d) * push;
      }
    }
    for (const [a, b] of lines) {
      const ex = x[a] - x[b];
      const ey = y[a] - y[b];
      const d = Math.hypot(ex, ey) || 0.01;
      const pull = (d * d) / k;
      dx[a] -= (ex / d) * pull; dy[a] -= (ey / d) * pull;
      dx[b] += (ex / d) * pull; dy[b] += (ey / d) * pull;
    }
    for (let i = 0; i < n; i += 1) {
      const d = Math.hypot(dx[i], dy[i]) || 0.01;
      const move = Math.min(d, heat);
      x[i] = Math.min(width - margin, Math.max(margin, x[i] + (dx[i] / d) * move));
      y[i] = Math.min(height - margin, Math.max(margin, y[i] + (dy[i] / d) * move));
    }
    heat *= 0.96;
  }
  graph.nodes.forEach((node, i) => spots.set(node.path, { x: x[i], y: y[i] }));
  return spots;
}
