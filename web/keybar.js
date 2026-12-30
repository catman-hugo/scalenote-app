// The row of buttons above the on-screen keyboard of a phone or tablet (1.0.8).
//
// A phone keyboard has no Tab, no Ctrl and no arrow keys, so a list item could not be put under
// another one there at all. The row only shows while a page is being typed in with the on-screen
// keyboard, and its buttons and their order are chosen like those of the top bar (layoutrules.js).

import { addParagraphAfter, unitRangeOf } from "./blockops.js";
import { icon } from "./icons.js";
import { strings } from "./strings.js";

// The window gets shorter when the keyboard opens. A smaller change is something else, such as
// the system's own bars coming and going.
const KEYBOARD_PX = 120;

/** Follows the height of the window and says whether an on-screen keyboard is taking part of it. */
export function keyboardWatch(width, height) {
  let seen = { width, tallest: height };
  return (nowWidth, nowHeight) => {
    // Turned on its side: another shape, so what was seen before says nothing.
    if (nowWidth !== seen.width) seen = { width: nowWidth, tallest: 0 };
    seen.tallest = Math.max(seen.tallest, nowHeight);
    return seen.tallest - nowHeight >= KEYBOARD_PX;
  };
}

/** The lowest place on screen for a menu: the top of the row while it shows, else the window's edge. */
export function roomBottom() {
  const bar = document.getElementById("keyBar");
  return bar && !bar.hidden ? bar.getBoundingClientRect().top : window.innerHeight;
}

// The kind of list item the cursor is in, the innermost one, or null.
function itemType(editor) {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const { name } = $from.node(depth).type;
    if (name === "listItem" || name === "taskItem") return name;
  }
  return null;
}

// Heading 1, 2, 3 and back to ordinary text.
function nextHeading(editor) {
  const level = editor.isActive("heading") ? editor.getAttributes("heading").level : 0;
  if (level >= 3) return editor.chain().focus().setParagraph().run();
  return editor.chain().focus().setHeading({ level: level + 1 }).run();
}

// Opens the block menu by typing its "/", on a new line when this one has text. Pressed again
// it takes the "/" away.
function addBlock(editor) {
  const { selection } = editor.state;
  const { parent } = selection.$from;
  if (parent.textContent === "/") return editor.chain().focus().deleteRange({ from: selection.$from.start(), to: selection.$from.end() }).run();
  if (parent.type.name !== "paragraph" || parent.content.size > 0 || itemType(editor)) addParagraphAfter(editor, unitRangeOf(editor.state.doc, selection).last);
  return editor.chain().focus().insertContent("/").run();
}

const ACTIONS = {
  keyUndo: { icon: "undo", run: (e) => e.chain().focus().undo().run(), can: (e) => e.can().undo() },
  keyRedo: { icon: "redo", run: (e) => e.chain().focus().redo().run(), can: (e) => e.can().redo() },
  keyBlock: { icon: "plus", run: addBlock },
  keyHeading: { icon: "heading", run: nextHeading, on: (e) => e.isActive("heading") },
  keyBold: { icon: "bold", run: (e) => e.chain().focus().toggleBold().run(), on: (e) => e.isActive("bold") },
  keyList: { icon: "bullets", run: (e) => e.chain().focus().toggleBulletList().run(), on: (e) => itemType(e) === "listItem" && e.isActive("bulletList") },
  keyTask: { icon: "task", run: (e) => e.chain().focus().toggleTaskList().run(), on: (e) => itemType(e) === "taskItem" },
  keyIndent: { icon: "indent", run: (e) => e.chain().focus().sinkListItem(itemType(e)).run(), can: (e) => Boolean(itemType(e)) && e.can().sinkListItem(itemType(e)) },
  keyOutdent: { icon: "outdent", run: (e) => e.chain().focus().liftListItem(itemType(e)).run(), can: (e) => Boolean(itemType(e)) && e.can().liftListItem(itemType(e)) },
};

/** Fills `bar` and keeps it up to date. `wanted()` says whether the row is switched on. */
export function attachKeybar(editor, bar, wanted) {
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", strings.keybar.label);
  const names = strings.settings.layout.items;
  const buttons = Object.entries(ACTIONS).map(([id, action]) => {
    const node = document.createElement("button");
    node.type = "button";
    node.id = id;
    node.className = "icon-button key-button";
    node.append(icon(action.icon));
    node.title = names[id];
    node.setAttribute("aria-label", names[id]);
    // The press must not take the focus out of the page: the keyboard would close.
    node.addEventListener("mousedown", (event) => event.preventDefault());
    node.addEventListener("click", () => {
      action.run(editor);
      refresh();
    });
    bar.append(node);
    return { node, ...action };
  });

  const isOpen = keyboardWatch(window.innerWidth, window.innerHeight);
  let open = false;

  function refresh() {
    const show = open && wanted() && editor.isFocused && editor.isEditable;
    if (bar.hidden === show) {
      bar.hidden = !show;
      // The page is a row shorter or taller now, like when the keyboard itself opens.
      if (show) requestAnimationFrame(() => editor.isFocused && editor.view.dispatch(editor.state.tr.scrollIntoView()));
    }
    if (!show) return;
    for (const { node, can, on } of buttons) {
      const unusable = can ? !can(editor) : false;
      // Not `disabled`: a disabled button lets the press through, and the keyboard closes.
      node.setAttribute("aria-disabled", String(unusable));
      if (on) node.setAttribute("aria-pressed", String(on(editor)));
    }
  }

  window.addEventListener("resize", () => {
    open = isOpen(window.innerWidth, window.innerHeight);
    refresh();
  });
  editor.on("transaction", () => !bar.hidden && refresh());
  editor.on("focus", refresh);
  // Moving to a menu of the page and back is not leaving it.
  editor.on("blur", () => setTimeout(refresh, 0));
  return { refresh };
}
