// One icon set: plain 1.5px outlines on a 16px grid. Icons are decoration only, so they
// are hidden from screen readers; every button also has a text label.
const paths = {
  menu: "M2 4h12M2 8h12M2 12h12",
  arrowLeft: "M13 8H3M7 4L3 8l4 4",
  arrowRight: "M3 8h10M9 4l4 4-4 4",
  plus: "M8 3v10M3 8h10",
  // The row above the on-screen keyboard (1.0.8).
  heading: "M4 3v10M12 3v10M4 8h8",
  bold: "M5 3h3.75a2.5 2.5 0 0 1 0 5H5zM5 8h4.5a2.5 2.5 0 0 1 0 5H5z",
  bullets: "M3 4h.01M3 8h.01M3 12h.01M6 4h7.5M6 8h7.5M6 12h7.5",
  task: "M2.5 2.5h11v11h-11zM5 8l2 2 4-4",
  indent: "M2.5 3h11M8 6.5h5.5M8 9.5h5.5M2.5 13h11M2.5 5.75L5 8l-2.5 2.25",
  outdent: "M2.5 3h11M8 6.5h5.5M8 9.5h5.5M2.5 13h11M5 5.75L2.5 8 5 10.25",
  folder: "M2 4.5h4l1.5 1.5H14v6.5H2z",
  // A book with a spiral binding down the left side.
  notebook: "M5 2.5h8v11H5zM2.5 5h5M2.5 8h5M2.5 11h5",
  // A short upright bar, like the tab of a OneNote section. It is drawn filled.
  bar: "M6.25 3.25h3.5v9.5h-3.5z",
  note: "M4 2h5l3 3v9H4zM9 2v3h3",
  check: "M3 8.5l3.5 3.5L13 4.5",
  chevronRight: "M6 3l5 5-5 5",
  chevronDown: "M3 6l5 5 5-5",
  close: "M4 4l8 8M12 4l-8 8",
  chevronUp: "M3 10l5-5 5 5",
  settings: "M6.54 3.22 6.78 1.11 9.22 1.11 9.46 3.22 10.35 3.59 12.02 2.27 13.73 3.98 12.41 5.65 12.78 6.54 14.89 6.78 14.89 9.22 12.78 9.46 12.41 10.35 13.73 12.02 12.02 13.73 10.35 12.41 9.46 12.78 9.22 14.89 6.78 14.89 6.54 12.78 5.65 12.41 3.98 13.73 2.27 12.02 3.59 10.35 3.22 9.46 1.11 9.22 1.11 6.78 3.22 6.54 3.59 5.65 2.27 3.98 3.98 2.27 5.65 3.59zM8 5.6a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8z",
  // Six dots: a zero-length line with round ends draws one dot.
  grip: "M6 3.5h.01M10 3.5h.01M6 8h.01M10 8h.01M6 12.5h.01M10 12.5h.01",
  // A robot's face (1.0.11): a speech bubble looked like a place for comments.
  assistant: "M3 5h10v8.5H3zM8 5V2.5M7.25 2.25h1.5M1 8.25v2.25M15 8.25v2.25M6 8.25h.01M10 8.25h.01M6 11h4",
  search: "M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9zM10.4 10.4L14 14",
  archive: "M2 3h12v3.5H2zM3 6.5V13h10V6.5M6.5 9h3",
  trash: "M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.5 6.5v4.5M9.5 6.5v4.5",
  image: "M2.5 3h11v10h-11zM2.5 11l3.5-3.5 3 3 2-2 2.5 2.5M10.5 6h.01",
  star: "M8 2l1.85 3.75 4.15.6-3 2.9.7 4.1L8 11.4l-3.7 1.95.7-4.1-3-2.9 4.15-.6z",
  calendar: "M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3",
  // A page with lines already on it: a template.
  template: "M3 2.5h10v11H3zM5.5 5.5h5M5.5 8h5M5.5 10.5h3",
  pin: "M8 14s-4.5-4.3-4.5-8a4.5 4.5 0 0 1 9 0c0 3.7-4.5 8-4.5 8zM8 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z",
  repeat: "M3 7V6a2 2 0 0 1 2-2h7M10.5 2L13 4l-2.5 2M13 9v1a2 2 0 0 1-2 2H4M5.5 10L3 12l2.5 2",
  // Two cards on top of each other: flashcards.
  cards: "M4.5 5.5h9v7h-9zM2.5 3.5h9M2.5 3.5v6.5",
  bell: "M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14h3",
  lines: "M3 4h10M3 8h10M3 12h6",
  // A house: the home screen.
  home: "M2 7.5L8 2.5l6 5M3.5 6.5V13.5h9V6.5M6.5 13.5V9.5h3v4",
  today: "M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3M6 10l1.5 1.5L10.5 8.5",
  clock: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 5v3.2l2.2 1.3",
  tag: "M2.5 2.5h5.5l6 6-5.5 5.5-6-6zM5.5 5.5h.01",
  pen: "M3 13l.7-3.2L11 2.5l2.5 2.5-7.3 7.3zM9.6 3.9l2.5 2.5",
  eraser: "M2.5 10.5l6.5-7 4.5 4.5-5.5 6H5zM6 7l4.5 4.5",
  hand: "M5.5 8.5V3.8a1 1 0 0 1 2 0V8M7.5 7.5V2.8a1 1 0 0 1 2 0V8M9.5 7.5V4a1 1 0 0 1 2 0v5.5c0 2.5-1.6 4-4 4s-3.2-1-4.2-3L2.6 8.6a1 1 0 0 1 1.8-.8l1.1 1.5",
  code: "M5.5 4L2 8l3.5 4M10.5 4L14 8l-3.5 4",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  lasso: "M8 3c-3 0-5.5 1.3-5.5 3s2.5 3 5.5 3 5.5-1.3 5.5-3S11 3 8 3zM6.5 9.2c-.6 1.6-.1 3.2 1.4 4",
  highlighter: "M9.5 2.5l4 4-5 5-4-4zM4.5 7.5l-1 3.5 3.5-1M3 13.5h6",
  line: "M3 13L13 3",
  arrow: "M3 13L13 3M7 3h6v6",
  rectangle: "M2.5 4h11v8h-11z",
  ellipse: "M8 3.5c3.3 0 5.5 1.9 5.5 4.5S11.3 12.5 8 12.5 2.5 10.1 2.5 8 4.7 3.5 8 3.5z",
  sticky: "M3 2.5h10v7l-4 4H3zM13 9.5H9v4",
  paper: "M3 2.5h10v11H3zM3 6.5h10M3 9.5h10M6 2.5v11",
  undo: "M5.5 3.5l-3 3 3 3M2.5 6.5h6.5a3.5 3.5 0 0 1 0 7H6",
  redo: "M10.5 3.5l3 3-3 3M13.5 6.5H7a3.5 3.5 0 0 0 0 7h3",
  // Copy and paste on the canvas (0.7.8): two sheets, and a clipboard.
  copy: "M5.5 5.5h8v8h-8zM2.5 10.5v-8h8",
  paste: "M4 3.5H2.5v10h11v-10H12M5.5 2.5h5v2h-5zM5.5 8h5M5.5 10.5h3",
  folderOpen: "M2 13V4.5h4L7.5 6H12v2M2 13l2-5h11l-2 5z",
  // A page or folder that is on another device but not on this one (offline choices, 0.6.3).
  cloud: "M4.5 12.5h7a2.5 2.5 0 0 0 .3-5A3.5 3.5 0 0 0 5 6.3a3 3 0 0 0-.5 6.2z",
  // Statistics (three bars) and the graph view (three dots with lines), 1.0.10.
  stats: "M2.5 13.5h11M4.5 11V8M8 11V3M11.5 11V5.5",
  graph: "M4 2.5a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4zM12 4.3a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4zM6.5 10.1a1.7 1.7 0 1 0 0 3.4a1.7 1.7 0 1 0 0-3.4zM5.7 4.6l4.6 1M4.5 5.8l1.4 4.4M10.7 7.1L7.7 10.6",
  // The tabs of Settings that have no icon elsewhere, 1.0.10.
  layout: "M2.5 3h11v10h-11zM6 3v10M6 6h7.5",
  features: "M2.5 2.5h4.5v4.5h-4.5zM9 2.5h4.5v4.5h-4.5zM2.5 9h4.5v4.5h-4.5zM11.25 9v4.5M9 11.25h4.5",
  sync: "M3 7V6a2 2 0 0 1 2-2h7M10.5 2L13 4l-2.5 2M13 9v1a2 2 0 0 1-2 2H4M5.5 10L3 12l2.5 2",
  device: "M2.5 3h11v7.5h-11zM6 13.5h4M8 10.5v3",
  keyboard: "M1.5 4h13v8h-13zM4 6.5h.01M6.7 6.5h.01M9.3 6.5h.01M12 6.5h.01M5 9.5h6",
  about: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 7.5v3.2M8 5.2h.01",
  // Shared with other people (0.6.4): two people.
  people: "M6 3.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4zM2.5 13c0-2 1.6-3.5 3.5-3.5s3.5 1.5 3.5 3.5M10.5 4a1.8 1.8 0 1 1 0 3.6M11.5 9.6c1.2.3 2 1.6 2 3.4",
};

export function icon(name, { filled = false } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", paths[name]);
  path.setAttribute("fill", filled ? "currentColor" : "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}
