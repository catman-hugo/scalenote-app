// The small pieces the assistant's two screens are both built from.

import { BackendError } from "../backend.js";
import { strings } from "../strings.js";

const t = strings.assistant;

export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

export function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(text, onClick, className) {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

export function check(text, checked, onChange) {
  const box = make("input");
  box.type = "checkbox";
  box.checked = checked;
  box.addEventListener("change", () => onChange(box.checked));
  const label = make("label", "ai-check");
  label.append(box, make("span", "", text));
  return label;
}

export const sentence = (error) => t.errors[error instanceof BackendError ? error.code : ""] || strings.errors[error?.code] || t.errors.unknown;
