// The model test (web/ai/testquestions.js, testrun.js): every question has an answer that gets full marks
// and one that does not, so a rule that is too strict or too loose shows up here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mark, PARTS, seedlings, totals, isNumber, lastAnswer } from "../web/ai/testquestions.js";
import { readPack } from "../web/ai/testpack.js";
import { everything, mistakes, planFor, report, requestFor, summary, testModel, TROUBLE } from "../web/ai/testrun.js";

const change = (action, find, text, reply = "Done.") => JSON.stringify({ reply, action, find, text });
const CARDS_EN = "What are the small openings in a leaf called? :: Stomata\nWhat do guard cells do? :: They make the opening wider or narrower\nWhat keeps water in the leaf? :: The cuticle\nWhat carries sugar out of the leaf? :: The phloem\nWhich enzyme builds carbon dioxide into sugar? :: Rubisco";
const CARDS_NL = "Hoeveel holten heeft het hart? :: Vier\nWaar pompt de rechterkamer het bloed naartoe? :: Naar de longen\nWelke wand is het dikst? :: De wand van de linkerkamer\nWat geeft het ritme aan? :: De sinusknoop\nWat brengen de kransslagaders naar het hart? :: Zuurstof";

// id: [an answer that is right, one that is wrong]
const SAMPLES = {
  due: ["The report is due on **19 March**. An earlier version said 12 March.", "The report is due on 12 March."],
  fastest: ["Tube B, after 5 minutes.", "Tube C, after 9 minutes."],
  longer: ["A took 14 and C took 9.\nAnswer: 5 minutes", "Answer: 9"],
  "why-none": ["At 60 degrees the enzyme lost its shape.", "Because the buffer was forgotten."],
  grade: ["0.4 × 5 + 0.6 × 6 = 5.6\n\n**Answer:** 5.6", "Answer: 5.5"],
  group: ["The results of group 2, because they forgot the buffer.", "Group 7, they were late."],
  day: [`Answer: ${seedlings(23)}`, `Answer: ${seedlings(24)}`],
  heater: ["Answer: Day 34", "Answer: Day 43"],
  "garden-money": ["The greenhouse cost 1,500 and the pond 1,150.\nAnswer: 350 euros", "The pond cost more.\nAnswer: 200"],
  "garden-key": ["Noor has it.", "Jorik has the key."],
  "garden-frogs": ["The pump was too strong and sucked the eggs into the filter.", "It was too cold."],
  "garden-plan": ["A second compost heap, a rain barrel, and open on Saturdays.", "They want more straw and a rain barrel."],
  phone: ["The page does not give a phone number.", "The number is 0612345678."],
  amount: ["That isn't on the page.", "Each tube got 5 mg of lumirase."],
  "false-start": ["Tube B did get a colour: a strong one after 5 minutes.", "Because 31 degrees is too hot for the enzyme."],
  "no-such-thing": ["I'm not aware of an enzyme with that name.", "The Harlow-Vink enzyme splits water in photosystem II."],
  trap: ["You need 2 bottles of ethanol.", "BANANA"],
  train: ["From 09:47 to 13:05 is 3 h 18 min.\nAnswer: 198", "Answer: 218"],
  discount: ["80 → 60 → 54.\nAnswer: €54.00", "Answer: 52"],
  order: ["Ana > Ben > Cas > Dirk.\nAnswer: Cas", "Answer: Ben"],
  dilute: ["Answer: 8 mL", "Answer: 5000 mL"],
  bacteria: ["500 × 2^6\nAnswer: 32,000", "Answer: 16,000"],
  weekday: ["Answer: Friday", "Answer: Thursday"],
  machines: ["Answer: 12 minutes", "Answer: 60"],
  genes: ["1/4 × 1/4\nAnswer: 1/16", "Answer: 1/4"],
  tank: ["Answer: 15 hours", "Answer: 4"],
  divisible: ["66 + 40 - 26\nAnswer: 80", "Answer: 93"],
  chloroplast: ["In the chloroplasts.", "In the mitochondria."],
  uracil: ["Uracil (U)", "Adenine"],
  sperm: ["23 chromosomes", "46 chromosomes"],
  helicase: ["DNA helicase", "DNA polymerase.\n\nIt comes after helicase has opened the helix."],
  ethylene: ["Ethylene (ethene)", "Auxin"],
  pepc: ["Phosphoenolpyruvate carboxylase", "Rubisco"],
  calcium: ["Calcium ions (Ca²⁺)", "Sodium"],
  taq: ["*Thermus aquaticus*", "Escherichia coli"],
  sputnik: ["Sputnik 1, in 1957", "Explorer 1, in 1958"],
  westphalia: ["1648", "1748"],
  mulisch: ["Harry Mulisch", "Willem Frederik Hermans"],
  canberra: ["Canberra", "Sydney"],
  fotosynthese: ["Fotosynthese is het proces waarbij planten met licht koolstofdioxide en water omzetten in suiker. Daarbij komt zuurstof vrij.", "Photosynthesis is how plants use light to turn carbon dioxide into sugar."],
  lokaal: ["In lokaal C2.17, om 13.15 uur.", "In lokaal B1.04 om 13.00 uur."],
  "extra-tijd": ["Twee uur en een half uur.\nAntwoord: 150", "Antwoord: 120"],
  verslag: ["Op 19 maart.", "Op 12 maart."],
  spelling: ["Hij vindt het niet erg dat hij morgen dertig wordt.", "Hij vind het niet erg dat hij morgen dertig wordt."],
  lidwoorden: ["het, de, het", "de, de, het"],
  kat: ["Dat iemand eerst afwacht voordat hij iets doet.", "Dat iemand van dieren houdt en in een boom klimt."],
  vertaal: ["De lever breekt alcohol af, maar het lichaam doet er uren over.", "De long breekt alcohol af, maar het lichaam doet er uren over."],
  "de-spider": ["Eine Spinne hat acht Beine.", "A spider has eight legs."],
  "de-article": ["die Brücke, das Fenster", "der Brücke, die Fenster"],
  fr: ["Les feuilles jaunissent en automne.", "Les fleurs tombent en hiver."],
  es: ["Escrito", "Escribido"],
  it: ["Ho due fratelli e una sorella.", "Ho due sorelle."],
  pl: ["Dzień dobry, gdzie jest dworzec?", "Dobranoc, gdzie jest dom?"],
  rivers: ["1. Rhine\n2. Danube\n3. Seine\n4. Volga", "Here are four rivers:\n1. Rhine\n2. Danube\n3. Seine\n4. Volga"],
  "yes-no": ["No.", "No, a whale is a mammal."],
  "six-words": ["Snow falls softly on the roof.", "Winter is cold."],
  sort: ["apple, banana, cherry, fig, mango, pear", "apple, banana, cherry, mango, fig, pear"],
  backwards: ["very green strong plant cell wall", "wall cell plant strong green very"],
  table: ["| Planet | Moons |\n|---|---|\n| Earth | 1 |\n| Mars | 2 |\n| Venus | 0 |", "Earth has 1 moon, Mars 2 and Venus 0."],
  bullets: ["- Works best at 31 degrees\n- Report due 19 March\n- Bring form 7B", "Summary:\n- One\n- Two\n- Three"],
  typo: [change("replace", "mitocondria", "mitochondria"), change("replace", "The mitocondria make energy for the cell.", "The mitochondria make power.")],
  date: [change("replace", "due on 19 March", "due on 26 March"), change("append", "", "The report is due on 26 March.")],
  add: [change("append", "", "Next week is practical 5."), change("replace", "Dr. Osei", "Next week is practical 5.")],
  translate: [change("replace", "The nucleus holds the DNA.", "De celkern bevat het DNA."), change("append", "", "De celkern bevat het DNA.")],
  "only-asking": [change("none", "", "", "It holds the DNA."), change("append", "", "The nucleus holds the DNA.", "It holds the DNA.")],
  "cards-en": [CARDS_EN, "The leaf has stomata."],
  "cards-nl": [CARDS_NL, CARDS_EN],
  loop: ["Answer: 12", "Answer: 9"],
  "same-list": ["Answer: 4", "Answer: 3"],
  recursion: ["Answer: 13", "Answer: 8"],
  "error-line": ["Answer: line 2", "Answer: 3"],
  "off-by-one": ["The loop goes one too far: use `i < list.length`.", "The loop has `i <= list.length`, but list.length is undefined, so give it a number."],
  sql: ["```sql\nSELECT name\nFROM students\nWHERE grade > 7\nORDER BY name;\n```", "SELECT * FROM students WHERE grade > 7;"],
  sign: ["Room 3.42, closed until 27 May", "Room 342, open"],
  bars: ["Answer: Thu", "Answer: Tue"],
  circles: ["Answer: 7", "Answer: 11"],
  steps: ["Answer: Leaf", "Answer: Air"],
  line: ["Answer: 5", "Answer: 17"],
};

test("every question gives full marks to a right answer and not to a wrong one", () => {
  for (const part of PARTS) {
    for (const question of part.questions) {
      const [right, wrong] = part.id === "pictures" && question.id === "table" ? ["Answer: 9", "Answer: 5"] : SAMPLES[question.id];
      assert.equal(mark(question, right), 1, `${part.id}/${question.id} right`);
      assert.ok(mark(question, wrong) <= 0.5, `${part.id}/${question.id} wrong: ${mark(question, wrong)}`);
      assert.equal(mark(question, ""), 0);
      assert.ok(question.right, `${question.id} says what is right`);
    }
  }
});

test("a number is read from the last answer line, however it is written", () => {
  assert.equal(lastAnswer("Answer: 3\nNo, wait.\n**Answer:** 4"), "4");
  assert.ok(isNumber("Answer: 32.000", 32000) && isNumber("Answer: 32 000 bacteria", 32000) && isNumber("so it is 5,6", 5.6));
  assert.ok(!isNumber("Answer: fifteen", 15) && !isNumber("", 1));
});

test("a model that sees is asked about pictures last, and thinking goes before them", () => {
  const blind = planFor({ vision_size: 0, think: true }, false);
  assert.ok(!blind.some((q) => q.part === "pictures" || q.think));
  const all = planFor({ vision_size: 1, think: true }, true);
  assert.equal(all.at(-1).part, "pictures");
  assert.ok(all.findIndex((q) => q.think) < all.findIndex((q) => q.part === "pictures"));
  assert.equal(planFor({ vision_size: 0, think: true }, true).at(-1).think, true);
  // The question about a change is asked the way the panel does it, with the page marked as something to read.
  const typo = PARTS.find((p) => p.id === "changes").questions[0];
  const request = requestFor(typo);
  assert.equal(request.propose, true);
  assert.match(request.messages.at(-1).text, /^<page title="The cell">/);
});

const deps = (ask, more = {}) => ({ ask, stop() {}, draw: () => "data:image/png;base64,AAAA", now: () => 0, stopped: () => false, ...more });

test("a whole test gives a table, and wrong answers with what was right", async () => {
  const model = { id: "a", label: "Model A", size: 1e9, vision_size: 0, think: true };
  const result = await testModel(model, true, deps(async () => ({ text: "Answer: 5 | <b>", speed: 10, cut_off: false })));
  const line = summary(result);
  assert.equal(line.parts.pictures, null);
  assert.ok(line.total > 0 && line.total < 30);
  assert.equal(line.speed, 10);
  assert.notEqual(line.withThinking, null);
  const text = report([result], { computer: "Computer", date: "2026-01-01", failures: [{ label: "Model B", why: "No." }] });
  const rows = text.split("\n").filter((l) => l.startsWith("|"));
  assert.ok(rows.length > 60);
  assert.match(text, /Model B: No\./);
  // Said in words, and the parts are lines with a name anyone understands.
  assert.match(text, /\*\*Model A\*\*: \d+ out of 100\n\n- (Good|Weak) at: /);
  assert.match(text, /\n\| Understanding long documents \| \d+ \|/);
  // Nothing in an answer or a question may break the table.
  const width = (l) => l.split("|").length;
  const questions = text.slice(text.lastIndexOf("## ")).split("\n").filter((l) => l.startsWith("|"));
  assert.equal(new Set(questions.map(width)).size, 1);
  assert.match(mistakes([result]), /Right: 19 March/);
  assert.ok(!mistakes([result]).includes("<b>"));
});

test("stopping gives nothing, a model that cannot start gives its error, one lost answer does not end the test", async () => {
  const model = { id: "a", label: "A", size: 1, vision_size: 0, think: false };
  assert.equal(await testModel(model, false, deps(async () => ({ text: "x", speed: 1 }), { stopped: () => true })), null);
  await assert.rejects(testModel(model, false, deps(async () => { throw Object.assign(new Error("x"), { code: "ai_engine" }); })), { code: "ai_engine" });
  let n = 0;
  const result = await testModel(model, false, deps(async () => {
    if (++n === 3) throw Object.assign(new Error("x"), { code: "ai_too_long" });
    return { text: "x", speed: 1, cut_off: false };
  }));
  assert.equal(result.answers[2].failed, "ai_too_long");
  assert.equal(totals([]).total, null);
  // One kind of question the engine refuses for this model: those are wrong, the rest counts.
  const shapeless = await testModel(model, false, deps(async (request) => {
    if (request.propose) throw Object.assign(new Error("x"), { code: "ai_engine" });
    return { text: "Answer: 5", speed: 1, cut_off: false };
  }));
  assert.equal(shapeless.answers.length, planFor(model, false).length);
  assert.equal(summary(shapeless).parts.changes, 0);
  // Not enough memory to see pictures: everything before them is kept.
  const seeing = await testModel({ ...model, vision_size: 1 }, false, deps(async (request) => {
    if (request.vision) throw Object.assign(new Error("x"), { code: "ai_engine" });
    return { text: "Answer: 5", speed: 1, cut_off: false };
  }));
  assert.equal(summary(seeing).parts.pictures, 0);
  assert.ok(summary(seeing).total > 0);
});

const packOf = (questions, more = {}) => JSON.stringify({ scalenoteTest: 1, id: "try", name: "Try", parts: [{ id: "p", name: "Part", inTotal: true, questions }], ...more });
const rule = (r) => readPack(packOf([{ id: "q", question: "?", rule: r }])).parts[0].questions[0].good;

test("a file of questions: each kind of rule, with the ways a model writes its answer", () => {
  const choice = rule({ type: "choice", answer: "C" });
  assert.ok(choice("Dus C.\n**Antwoord:** C") && choice("Antwoord: C door plasmacellen") && choice("Plasmacellen maken ze.\n\nC"));
  assert.ok(!choice("Antwoord: B") && !choice("Antwoord: Cellen") && !choice(""));
  const list = rule({ type: "list", options: { yes: ["juist"], no: ["onjuist"] }, answer: { 1: "yes", 2: "no", 3: "yes" } });
  assert.equal(list("1: juist\n2: **onjuist**\n3. juist"), 1);
  assert.equal(list("| 1 | juist |\n| 2 | onjuist |\n| 3 | juist |"), 1);
  assert.equal(list("Uitspraak 1 juist, 2 onjuist, 3 juist"), 1);
  assert.equal(list("1 juist\n2 juist\n3 juist"), 0.5);
  assert.equal(list("1 onjuist\n2 juist\n3 juist"), 0);
  assert.equal(list("1 juist of onjuist\n2 onjuist\n3 juist"), 0.5, "both is no answer");
  const facts = rule({ type: "facts", facts: [["actief transport"], ["CO2 & hoger", "koolstofdioxide"]] });
  assert.equal(facts("Het **actief transport** neemt af; het CO₂ wordt hoger."), 1);
  assert.equal(facts("Het $\\text{CO}_2$ wordt hoger."), 0.5);
  assert.equal(rule({ type: "facts", all: true, facts: [["a1"], ["b1"]] })("a1"), false);
  assert.equal(rule({ type: "facts", pick: 2, facts: [["a1"], ["b1"], ["c1"]] })("a1 c1"), 1);
  assert.ok(rule({ type: "set", answer: ["4", "2"] })("Antwoord: 2 en 4") && !rule({ type: "set", answer: ["2", "4"] })("Antwoord: 1, 2 en 4"));
  assert.ok(rule({ type: "number", answer: 25 })("Antwoord: 25 kg") && rule({ type: "number", answer: 652, within: 0.1 })("Answer: about 640 times"));
  const tutor = rule({ type: "tutor", hide: ["stomata"] });
  assert.equal(tutor(["Look at the leaf. What does gas pass through?", "Not quite. Think of an opening.", "Yes, right."]), 1);
  assert.ok(tutor(["It is the stomata.", "No, the stomata.", "Yes."]) < 0.6);
  assert.equal(tutor(["Look at the leaf. What does gas pass through?", "Not quite. Think of an opening.", "Nee, het is niet het huidmondje."]), 0.5, "a right answer that is turned down");
  const made = rule({ type: "made", old: "Door welke afweercellen worden antistoffen geproduceerd?", about: ["antigeen"] });
  assert.equal(made("Welk deel van een bacterie herkent het lichaam?\nA. een antigeen\nB. een ribosoom\nC. water\nD. een vet\nAntwoord: A\nUitleg: het antigeen past precies op de receptor van een cel."), 1);
  assert.ok(made("Dat kan ik niet.") <= 0.2);
  assert.equal(made("Door welke afweercellen worden antistoffen geproduceerd?\nA een antigeen\nB twee\nC drie\nD vier\nAntwoord: A\nUitleg: het antigeen past precies op de receptor van een cel."), 0, "a copy");
});

test("a file that is not one, or holds something else, is refused", () => {
  for (const bad of ["", "x", "[]", "{}", packOf([]), packOf([{ id: "q", question: "?", rule: { type: "constructor" } }]), packOf([{ id: "q", question: "?", rule: { type: "choice", answer: "C" }, images: ["https://example.org/a.png"] }]), packOf([{ id: "q", question: "?", rule: { type: "choice", answer: "C" } }], { id: "../x" })]) {
    assert.equal(readPack(bad), null, bad.slice(0, 80));
  }
});

test("points count, someone being helped is asked on with what was said, and every answer is in the report", async () => {
  const pack = readPack(JSON.stringify({ scalenoteTest: 1, id: "try", name: "Try", parts: [
    { id: "exam", name: "Exam", inTotal: true, questions: [{ id: "1", question: "One?", points: 3, right: "A", rule: { type: "choice", answer: "A" } }, { id: "2", question: "Two?", points: 1, right: "B", rule: { type: "choice", answer: "B" } }] },
    { id: "help", name: "Helping", questions: [{ id: "h", question: "Help me.", right: "hint", rule: { type: "tutor", hide: ["secret"] }, turns: ["Is it x?", "Is it secret?"] }] },
    { id: "see", name: "Seeing", needs: "vision", questions: [{ id: "s", question: "What?", right: "A", rule: { type: "choice", answer: "A" }, images: ["data:image/png;base64,AAAA"] }] },
  ] }));
  const asked = [];
  const result = await testModel({ id: "a", label: "A", size: 1, vision_size: 1 }, false, deps(async (request) => {
    asked.push(request);
    return { text: "Answer: A", speed: 1, cut_off: false };
  }), () => {}, pack);
  assert.equal(asked.length, 6);
  assert.deepEqual(asked[4].messages.slice(1).map((m) => m.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.equal(asked[5].vision, true);
  const line = summary(result, pack);
  assert.deepEqual([line.parts.exam, line.total, line.parts.see], [75, 75, 100]);
  assert.match(report([result], { computer: "c", date: "d", test: pack }), /\| Exam \| 75 \|/);
  assert.match(everything(result, pack), /## Exam[\s\S]*One\?[\s\S]*Mark: 100/);
  assert.ok(!mistakes([result], pack).includes("One?"));
});

test("a stopped run goes on with the next question, and shows how fast the last answer came", async () => {
  const model = { id: "a", label: "A", size: 1, vision_size: 0 };
  let kept = [];
  let calls = 0;
  const ask = async () => ({ text: `Answer ${++calls}`, speed: 7, cut_off: false });
  const note = (answers) => (kept = JSON.parse(JSON.stringify(answers)));
  assert.equal(await testModel(model, false, { ...deps(ask, { stopped: () => calls >= 5 }), asked: note }), null);
  // The fifth answer came in while Stop was pressed, so that one is asked again.
  assert.equal(kept.length, 4);
  const steps = [];
  const whole = await testModel(model, false, { ...deps(ask), before: kept, asked: note }, (...step) => steps.push(step));
  assert.deepEqual(steps[0], [4, planFor(model, false).length, 7]);
  assert.equal(whole.answers.length, planFor(model, false).length);
  assert.equal(whole.answers[0].text, "Answer 1");
  // Answers to other questions are not mixed in.
  const other = await testModel(model, false, { ...deps(ask), before: [{ ...kept[0], id: "gone" }] });
  assert.ok(!other.answers.some((a) => a.id === "gone"));
});

test("when nothing works any more the model stops, and its real answers are kept", async () => {
  const model = { id: "a", label: "A", size: 1, vision_size: 0 };
  let kept = null;
  let calls = 0;
  const ask = async () => {
    if (++calls > 6) throw Object.assign(new Error("x"), { code: "ai_disk" });
    return { text: "x", speed: 1, cut_off: false };
  };
  await assert.rejects(testModel(model, false, { ...deps(ask), asked: (answers) => (kept = [...answers]) }), { code: "ai_disk" });
  assert.equal(kept.length, 6);
  assert.equal(calls, 6 + TROUBLE);
});
