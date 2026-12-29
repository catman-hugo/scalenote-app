// Asking the assistant on a phone. The engine is Android's own code in a process of its own
// (scripts/patch-android.mjs); the page talks to it through one object, ScaleNoteAssistant.
// `win` is a parameter so the tests can hand in a stand-in.

export const phoneBridge = (win = globalThis.window) => {
  const bridge = win?.ScaleNoteAssistant;
  return bridge && typeof bridge.ask === "function" ? bridge : null;
};

// Sends one question and resolves with the whole answer; `onPiece` gets it as it is written.
// A question that was stopped keeps what had arrived.
export function askPhone({ path, gpu, messages }, onPiece, win = globalThis.window) {
  const bridge = phoneBridge(win);
  if (!bridge) return Promise.reject({ code: "ai_unsupported" });
  return new Promise((resolve, reject) => {
    let text = "";
    const done = (settle, value) => {
      delete win.__scalenoteAssistant;
      settle(value);
    };
    win.__scalenoteAssistant = (kind, words) => {
      if (kind === "piece") {
        text += words;
        onPiece(words);
      } else if (kind === "done" || words === "ai_stopped") done(resolve, { text, speed: 0, cut_off: false });
      else done(reject, { code: words });
    };
    // Only the question itself carries pictures; earlier turns are words.
    bridge.ask(JSON.stringify({ path, gpu, messages: messages.map(({ role, text }) => ({ role, text })), pictures: messages.at(-1)?.images?.slice(0, 2) ?? [] }));
  });
}

export const cancelPhone = (win = globalThis.window) => phoneBridge(win)?.cancel();
export const phoneOff = (win = globalThis.window) => phoneBridge(win)?.off();
