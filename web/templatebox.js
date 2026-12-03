// "New from template": a name for the new page and the list of templates (0.8.3).

import { strings } from "./strings.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * Opens the box in `dialog`. `templates` is [{ path, name }]; `create(path, title)` makes the
 * page ("" for the title means the usual name for a new page).
 */
export function openTemplates(dialog, templates, create) {
  const t = strings.templates;
  const head = make("h2", "", t.title);
  const parts = [head];
  if (templates.length) {
    const label = make("label", "dialog-field");
    const input = make("input");
    input.type = "text";
    input.maxLength = 100;
    input.id = "templateName";
    input.autocomplete = "off";
    input.placeholder = strings.newNoteTitle;
    label.append(make("span", "", t.name), input);
    const list = make("ul", "template-list");
    let used = false;
    for (const template of templates) {
      const row = make("li");
      const button = make("button", "tag-page", template.name);
      button.type = "button";
      button.addEventListener("click", () => {
        // Two quick presses must not make two pages.
        if (used) return;
        used = true;
        dialog.close();
        create(template.path, input.value.trim());
      });
      row.append(button);
      list.append(row);
    }
    parts.push(label, list, make("p", "hint", t.hint));
  } else {
    parts.push(make("p", "", t.empty), make("p", "hint", t.hint));
  }
  const actions = make("div", "dialog-actions");
  const close = make("button", "", t.close);
  close.type = "button";
  close.addEventListener("click", () => dialog.close());
  actions.append(close);
  dialog.replaceChildren(...parts, actions);
  dialog.showModal();
}
