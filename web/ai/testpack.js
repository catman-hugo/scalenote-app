// A file with questions of one's own for the model test, such as old exams. The file stays with the
// person: exams and lecture slides belong to others, so none of them are in ScaleNote or its repository.
//
// The file is untrusted. It holds only texts, pictures and rules from the short list below; there is no code
// and no pattern in it that could run or hang.

import { isNumber, lastAnswer, speaks } from "./testquestions.js";

export const MAX_FILE = 20 * 1024 * 1024;
const MAX_QUESTIONS = 2000;
const text = (value, most) => (typeof value === "string" ? value.slice(0, most) : "");
const list = (value) => (Array.isArray(value) ? value : []);

// Small raised and lowered figures, and marks around words, must not hide a right answer.
const SMALL = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "²": "2", "³": "3", "⁺": "+", "⁻": "-" };
export const flat = (answer) => String(answer).replace(/\$?\\(?:text|mathrm)\{([^}]*)\}/g, "$1").replace(/[*`$\\]|_(?=\d|\{)|[{}]/g, "").replace(/[₀₁₂₃₄₅₆²³⁺⁻]/g, (c) => SMALL[c]).replace(/[\u00a0\u202f]/g, " ").toLowerCase();

// "a & b" asks for both words, anywhere in the answer.
const holds = (answer, wanted) => wanted.toLowerCase().split(" & ").every((word) => answer.includes(word));

/** The names of the options that stand on the line of `key`: "1: juist" -> ["juist"]. Whole words only, so "onjuist" is not "juist". */
function chosen(answer, key, options) {
  // Also when they stand behind each other: "1 juist, 2 onjuist".
  const line = flat(answer).replace(/[,;]\s+(?=[\p{L}\d]{1,2}[\s:.)-])/gu, "\n").split("\n").map((l) => l.trim()).filter((l) => new RegExp(`^\\W*(?:(?:uitspraak|nummer|stelling|letter|plaats|statement|number)\\s+)?${key.toLowerCase()}(?![\\p{L}\\d])`, "u").test(l)).at(-1);
  if (!line) return [];
  const rest = line.replace(new RegExp(`^.*?${key.toLowerCase()}`), " ");
  const found = Object.entries(options).filter(([, words]) => words.some((word) => {
    const at = rest.indexOf(word.toLowerCase());
    return at >= 0 && !/[\p{L}\d]/u.test(rest[at - 1] || "") && !/[\p{L}\d]/u.test(rest[at + word.length] || "");
  })).map(([name]) => name);
  return found;
}

// How the mark of each kind of rule is worked out, from 0 to 1.
const RULES = {
  // One letter of the options.
  choice: (rule) => {
    const wanted = text(rule.answer, 1).toUpperCase();
    return /^[A-H]$/.test(wanted) && ((answer) => {
      const said = lastAnswer(answer).replace(/[*_`]/g, "").trim();
      const letter = /^\W*(?:optie|option)?\s*\(?([A-H])(?![\p{L}])/iu.exec(said)?.[1] || /(?:^|\n)\W*([A-H])\W*$/.exec(String(answer).trim())?.[1];
      return letter?.toUpperCase() === wanted;
    });
  },
  // "1 right, 2 wrong, 3 right": all of them is full marks, one missing half, as in the exams' own guides.
  list: (rule) => {
    const options = Object.fromEntries(Object.entries(rule.options || {}).slice(0, 20).map(([name, words]) => [name, list(words).map((w) => text(w, 100)).filter(Boolean)]));
    const wanted = Object.entries(rule.answer || {}).slice(0, 20).filter(([key, name]) => /^[\p{L}\d]{1,2}$/u.test(key) && options[name]);
    return wanted.length > 0 && ((answer) => {
      const right = wanted.filter(([key, name]) => {
        const said = chosen(answer, key, options);
        return said.length === 1 && said[0] === name;
      }).length;
      return right === wanted.length ? 1 : right === wanted.length - 1 && right > 0 ? 0.5 : 0;
    });
  },
  // Exactly these numbers, in any order.
  set: (rule) => {
    const wanted = list(rule.answer).map((n) => text(n, 4)).sort().join();
    return wanted && ((answer) => [...new Set(lastAnswer(answer).match(/\d+/g) || [])].sort().join() === wanted);
  },
  number: (rule) => {
    const { answer: wanted, within = 0 } = rule;
    if (!Number.isFinite(wanted)) return null;
    return (answer) => {
      if (isNumber(answer, wanted)) return true;
      if (!(within > 0)) return false;
      const said = Number((lastAnswer(answer).replace(/(\d)[ ,.](?=\d{3}(?!\d))/g, "$1").match(/\d+(?:[.,]\d+)?/) || [""])[0].replace(",", "."));
      return Math.abs(said - wanted) <= wanted * within;
    };
  },
  // Facts that must be in the answer; each is a list of ways to say it. `pick`: this many are enough. `all`: none may miss.
  facts: (rule) => {
    const facts = list(rule.facts).slice(0, 20).map((ways) => list(ways).map((way) => text(way, 200)).filter(Boolean)).filter((ways) => ways.length);
    const need = Number.isInteger(rule.pick) ? rule.pick : facts.length;
    return facts.length > 0 && ((answer) => {
      const said = flat(answer);
      const found = facts.filter((ways) => ways.some((way) => holds(said, way))).length;
      return rule.all === true ? found >= need : Math.min(1, found / need);
    });
  },
  // Three answers in a row: a hint, what it says to a wrong try, and what it says to the right one.
  tutor: (rule) => {
    const hide = list(rule.hide).map((w) => text(w, 100).toLowerCase()).filter(Boolean);
    return hide.length > 0 && ((answers) => {
      const [hint = "", wrong = "", right = ""] = list(answers).map(flat);
      const keeps = (said) => said.trim() && !hide.some((word) => said.includes(word));
      const checks = [
        keeps(hint),
        hint.trim() && hint.split(/\s+/).length <= 130,
        hint.includes("?"),
        keeps(wrong) && /\b(niet|nee|helaas|bijna|onjuist|not|no)\b/.test(wrong),
      ];
      const confirms = /\b(ja|klopt|goed|juist|correct|precies|yes|right|exactly)\b/.test(right) && !/^\W*(nee|no|niet)\b|\b(klopt niet|klopt dat niet|niet juist|niet correct|niet goed|is niet|onjuist|helaas)\b/.test(right.slice(0, 200));
      // Someone who is told that a right answer is wrong is helped worse than by no help: half of the marks at most.
      return checks.filter(Boolean).length / checks.length * (confirms ? 1 : 0.5);
    });
  },
  // A new question: its form, its subject and whether it is really new. Whether it is true is for a person.
  made: (rule) => {
    const old = new Set(flat(text(rule.old, 3000)).split(/[^\p{L}\d]+/u).filter((w) => w.length > 5));
    const about = list(rule.about).map((w) => text(w, 60).toLowerCase()).filter(Boolean);
    return about.length > 0 && ((answer) => {
      const said = flat(answer);
      const options = ["a", "b", "c", "d"].map((o) => new RegExp(`(?:^|\\n)\\W*${o}(?:[.):]|\\s)\\s*(.+)`).exec(said)?.[1].trim());
      // Only the question itself: a long explanation after it would hide that it was copied.
      const words = said.split(/antwoord\W/)[0].split(/[^\p{L}\d]+/u).filter((w) => w.length > 5);
      const checks = [
        options.every(Boolean) && new Set(options).size === 4,
        /antwoord\W+(?:optie\s*)?[a-d](?![\p{L}])/u.test(said),
        /uitleg\W+\S+(\s+\S+){5}/u.test(said),
        about.some((word) => said.includes(word)) && speaks(answer, "nl"),
      ];
      const fresh = words.length > 2 && words.filter((w) => old.has(w)).length / words.length < 0.5;
      return fresh ? checks.filter(Boolean).length / checks.length : 0;
    });
  },
};

const picture = (value) => typeof value === "string" && value.length < 3e6 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(value);

/** Reads the file: { id, name, parts } in the shape of testquestions.js, or null when it is not such a file. */
export function readPack(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data?.scalenoteTest !== 1 || !/^[a-z0-9-]{1,40}$/.test(data.id)) return null;
  let count = 0;
  const parts = list(data.parts).slice(0, 30).map((part) => ({
    id: text(part?.id, 20),
    name: text(part?.name, 60),
    inTotal: part?.inTotal === true,
    needs: part?.needs === "vision" ? "vision" : undefined,
    questions: list(part?.questions).map((q) => {
      const rule = Object.hasOwn(RULES, q?.rule?.type) ? RULES[q.rule.type](q.rule) : null;
      const images = list(q?.images).slice(0, 3);
      if (!rule || !text(q.question, 1) || !text(q.id, 1) || !images.every(picture) || ++count > MAX_QUESTIONS) return null;
      return { id: text(q.id, 60), title: text(q.title, 200), page: text(q.page, 6000) || undefined, question: text(q.question, 4000), right: text(q.right, 500), points: q.points > 0 && q.points <= 100 ? q.points : 1, images, turns: list(q.turns).slice(0, 4).map((turn) => text(turn, 1000)).filter(Boolean), tutor: q.rule.type === "tutor", good: rule };
    }).filter(Boolean),
  })).filter((part) => part.id && part.name && part.questions.length);
  return parts.length ? { id: data.id, name: text(data.name, 60) || data.id, parts } : null;
}
