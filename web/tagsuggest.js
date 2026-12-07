// The "#" suggestions in the editor: typing "#pl" lists the tags that already exist and start with
// "pl", and choosing one writes it. It is off until it is switched on in Settings, and it only
// reads the tags of the pages on this device. What is offered is decided in tagsuggestrules.js.

import { Extension } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import { strings } from "./strings.js";
import { suggestTags } from "./tagsuggestrules.js";

const key = new PluginKey("tagSuggest");

// Opens the list only while there is something to offer, so a tag that is new (no match) leaves
// no empty box under the cursor and Enter keeps its normal job.
function quiet(inner) {
  let open = false;
  return {
    onStart(props) {
      if (!props.items.length) return;
      open = true;
      inner.onStart(props);
    },
    onUpdate(props) {
      if (props.items.length && !open) {
        open = true;
        inner.onStart(props);
      } else if (props.items.length) inner.onUpdate(props);
      else if (open) {
        open = false;
        inner.onExit();
      }
    },
    onKeyDown(props) {
      return open ? inner.onKeyDown(props) : false;
    },
    onExit() {
      if (open) inner.onExit();
      open = false;
    },
  };
}

const rowText = (item) => strings.tags.suggestRow.replace("{tag}", `#${item.name}`).replace("{count}", item.count === 1 ? strings.tags.suggestOne : strings.tags.suggestMany.replace("{count}", String(item.count)));

export const TagSuggest = Extension.create({
  name: "tagSuggest",

  addOptions() {
    // `names()` gives the list buildTagList makes; `render()` gives the floating list.
    return { enabled: () => false, names: () => [], render: () => ({}) };
  },

  addProseMirrorPlugins() {
    const { options } = this;
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: key,
        char: "#",
        startOfLine: false,
        allowSpaces: false,
        allow: ({ state, range }) => {
          if (!options.enabled()) return false;
          const $from = state.doc.resolve(range.from);
          return !$from.parent.type.spec.code && !$from.marks().some((mark) => mark.type.spec.code);
        },
        items: ({ query }) => suggestTags(options.names(), query).map((tag) => ({ ...tag, title: rowText(tag) })),
        // Written as a piece of text, not parsed: a "#" at the start of a line must stay a tag, and
        // the space after it lets the next word start.
        command: ({ editor, range, props }) => {
          editor.chain().focus().insertContentAt(range, [{ type: "text", text: `#${props.name} ` }]).run();
        },
        render: () => quiet(options.render()),
      }),
    ];
  },
});
