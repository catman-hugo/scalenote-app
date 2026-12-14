// A small reader for XML that came from another app (Evernote notes, the parts of a Word file).
// It builds a tree of `{ name, attrs, children }` where a child is another element or a string.
//
// Why it is written here and not taken from the browser: the same code runs in the tests, and it
// does only what these files need. It never fetches anything and never expands entities that the
// file defines itself (a "DOCTYPE" is skipped, so there is nothing to attack with); only the five
// standard entities, numbers and a few HTML names are known. Depth and size are limited.

export const XML_LIMITS = { maxDepth: 200, maxNodes: 2_000_000 };

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", reg: "®", hellip: "…", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", euro: "€", bull: "•", middot: "·", times: "×" };

/** Replaces &amp; style references. Unknown names and impossible numbers stay as they were written. */
export function decodeEntities(text) {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g, (whole, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
    }
    return NAMED[body] ?? whole;
  });
}

const fail = () => Object.assign(new Error("xml_invalid"), { code: "xml_invalid" });
const NAME = /[^\s/>=]+/y;

/**
 * Reads `text` and returns the root element. Throws an error with code "xml_invalid" for a file that
 * is not well formed enough to read (an unclosed tag, too deep, too many nodes).
 */
export function parseXml(text, limits = XML_LIMITS) {
  const root = { name: "#root", attrs: {}, children: [] };
  const stack = [root];
  let nodes = 0;
  let i = 0;
  const n = text.length;
  const addText = (value) => {
    if (value === "") return;
    const top = stack[stack.length - 1];
    const last = top.children[top.children.length - 1];
    if (typeof last === "string") top.children[top.children.length - 1] = last + value;
    else top.children.push(value);
  };
  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      addText(decodeEntities(text.slice(i)));
      break;
    }
    if (lt > i) addText(decodeEntities(text.slice(i, lt)));
    if (text.startsWith("<!--", lt)) {
      const end = text.indexOf("-->", lt + 4);
      if (end === -1) throw fail();
      i = end + 3;
    } else if (text.startsWith("<![CDATA[", lt)) {
      const end = text.indexOf("]]>", lt + 9);
      if (end === -1) throw fail();
      addText(text.slice(lt + 9, end));
      i = end + 3;
    } else if (text.startsWith("<?", lt)) {
      const end = text.indexOf("?>", lt + 2);
      if (end === -1) throw fail();
      i = end + 2;
    } else if (text.startsWith("<!", lt)) {
      // A DOCTYPE, possibly with an inner [ ... ] part. It is skipped as a whole, never read.
      let depth = 0;
      let j = lt + 2;
      for (; j < n; j++) {
        const c = text[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
      }
      if (j >= n) throw fail();
      i = j + 1;
    } else if (text[lt + 1] === "/") {
      const end = text.indexOf(">", lt + 2);
      if (end === -1) throw fail();
      const name = text.slice(lt + 2, end).trim();
      // An end tag closes the nearest open element of that name; stray ones are ignored.
      let k = stack.length - 1;
      while (k > 0 && stack[k].name !== name) k--;
      if (k > 0) stack.length = k;
      i = end + 1;
    } else {
      NAME.lastIndex = lt + 1;
      const named = NAME.exec(text);
      if (!named) throw fail();
      const element = { name: named[0], attrs: {}, children: [] };
      let j = NAME.lastIndex;
      let selfClosing = false;
      for (;;) {
        while (j < n && /\s/.test(text[j])) j++;
        if (j >= n) throw fail();
        if (text[j] === ">") {
          j++;
          break;
        }
        if (text[j] === "/" && text[j + 1] === ">") {
          selfClosing = true;
          j += 2;
          break;
        }
        NAME.lastIndex = j;
        const attr = NAME.exec(text);
        if (!attr) throw fail();
        j = NAME.lastIndex;
        while (j < n && /\s/.test(text[j])) j++;
        let value = "";
        if (text[j] === "=") {
          j++;
          while (j < n && /\s/.test(text[j])) j++;
          const quote = text[j];
          if (quote === '"' || quote === "'") {
            const close = text.indexOf(quote, j + 1);
            if (close === -1) throw fail();
            value = decodeEntities(text.slice(j + 1, close));
            j = close + 1;
          } else {
            const bare = /[^\s>]*/y;
            bare.lastIndex = j;
            value = decodeEntities(bare.exec(text)[0]);
            j = bare.lastIndex;
          }
        }
        element.attrs[attr[0]] = value;
      }
      if (++nodes > limits.maxNodes) throw fail();
      stack[stack.length - 1].children.push(element);
      if (!selfClosing) {
        if (stack.length > limits.maxDepth) throw fail();
        stack.push(element);
      }
      i = j;
    }
  }
  const first = root.children.find((c) => typeof c !== "string");
  if (!first) throw fail();
  return first;
}

/** The text inside an element, all levels joined. */
export function textOfNode(node) {
  if (typeof node === "string") return node;
  let out = "";
  for (const child of node.children) out += textOfNode(child);
  return out;
}

/** The first child element with this name, or null. */
export const childNamed = (node, name) => node.children.find((c) => typeof c !== "string" && c.name === name) || null;

/** Every child element with this name. */
export const childrenNamed = (node, name) => node.children.filter((c) => typeof c !== "string" && c.name === name);
