// Finding a home server and joining it without a code (Settings, Sync), and letting another
// device in from a paired one. The rules are in src-tauri/core/src/sync/service/joining.rs: a new
// server takes the first device, later ones wait until a paired device allows them after
// comparing a number.

import { backend } from "./backend.js";
import { strings } from "./strings.js";

const POLL_MS = 2000;
// Asking who is waiting opens a connection to each server, so it is done less often.
const REQUESTS_MS = 10000;

const fill = (template, values) => template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick) {
  const node = element("button", text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/** `button` opens the finding box (`box`); `requests` lists devices waiting to be let in. */
export function serverJoin({ logProblem, errorSentence, onPaired }) {
  const s = strings.settings;
  const box = element("div", "", "pair-join-box");
  box.id = "serverBox";
  box.hidden = true;
  const list = element("ul", "", "pair-list");
  list.id = "serverList";
  const message = element("p", "", "setting-hint");
  message.id = "serverMessage";
  message.setAttribute("role", "status");

  const host = element("input");
  host.type = "text";
  host.id = "serverHost";
  host.maxLength = 255;
  host.autocomplete = "off";
  host.placeholder = s.serverHostExample;
  const hostRow = element("label", "", "setting-row pair-field");
  hostRow.append(element("span", s.serverHostLabel, "setting-label"), host);
  const look = button(s.serverLook, () => find());
  look.id = "serverLook";
  const cancel = button(s.serverWaitingCancel, () => stopWaiting(""));
  cancel.id = "serverCancel";
  cancel.hidden = true;
  host.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    find();
  });
  const actions = element("div", "", "pair-actions");
  actions.append(look, cancel);
  box.append(element("p", s.serverFindHint, "setting-hint"), list, message, hostRow, actions);

  let waiting = null;
  // Settings was closed: nothing is asked any more.
  const gone = () => !box.isConnected || !box.closest("dialog")?.open;

  function stopWaiting(text) {
    if (waiting) clearTimeout(waiting);
    waiting = null;
    cancel.hidden = true;
    message.textContent = text;
    backend.syncCancelJoin().catch((error) => logProblem("stopping a join failed", error));
  }

  async function answered(reply) {
    if (reply.state === "paired") {
      stopWaiting(fill(s.pairDone, { name: reply.detail }));
      list.replaceChildren();
      await onPaired();
    } else if (reply.state === "waiting") {
      message.textContent = `${fill(s.serverWaiting, { number: reply.detail })} ${s.serverTakenWarning}`;
      cancel.hidden = false;
      waiting = setTimeout(poll, POLL_MS);
    } else {
      stopWaiting(reply.state === "needsCode" ? s.serverNeedsCode : s.serverRefused);
    }
  }

  async function poll() {
    if (gone()) return stopWaiting("");
    try {
      const reply = await backend.syncPollJoin();
      // Cancelled while the question was on its way.
      if (waiting !== null) await answered(reply);
    } catch (error) {
      logProblem("waiting for a server failed", error);
      stopWaiting(errorSentence(error));
    }
  }

  function showServers(servers) {
    list.replaceChildren();
    for (const server of servers) {
      const item = element("li", "", "server-row");
      const text = element("span", server.name);
      text.append(element("small", server.paired ? s.serverPaired : server.fresh ? s.serverNew : s.serverTaken));
      item.append(text);
      if (!server.paired) {
        item.append(
          button(s.serverConnect, async () => {
            if (waiting) stopWaiting("");
            try {
              if (!(await backend.syncStatus()).enabled) {
                message.textContent = s.serverSyncOff;
                return;
              }
              await answered(await backend.syncAskJoin(server.address, server.id));
            } catch (error) {
              logProblem("asking to join a server failed", error);
              message.textContent = errorSentence(error);
            }
          }),
        );
      }
      list.append(item);
    }
  }

  async function find() {
    if (look.disabled) return;
    look.disabled = true;
    message.textContent = s.serverFinding;
    try {
      const servers = await backend.syncFindServers(host.value.trim());
      showServers(servers);
      message.textContent = servers.length ? "" : s.serverNone;
    } catch (error) {
      logProblem("looking for servers failed", error);
      message.textContent = errorSentence(error);
    } finally {
      look.disabled = false;
    }
  }

  const open = button(s.serverFindButton, () => {
    box.hidden = !box.hidden;
    if (!box.hidden) find();
  });
  open.id = "serverOpen";

  const requests = element("div");
  requests.id = "joinRequests";

  async function answer(request, allow) {
    try {
      const done = await backend.syncAnswerJoin(request.server, request.id, allow);
      requests.replaceChildren();
      if (!done) requests.append(element("p", s.joinExpired, "setting-hint"));
      else await askRequests();
    } catch (error) {
      logProblem("answering a join request failed", error);
      requests.replaceChildren(element("p", errorSentence(error), "setting-hint"));
    }
  }

  async function askRequests() {
    const waitingDevices = await backend.syncJoinRequests();
    requests.replaceChildren(
      ...waitingDevices.map((request) => {
        const item = element("div", "", "pair-code-box join-request");
        const text = element("span", fill(s.joinRequest, { name: request.name, server: request.serverName, number: request.number }));
        item.append(text, button(s.joinAllow, () => answer(request, true)), button(s.joinRefuse, () => answer(request, false)));
        return item;
      }),
    );
  }

  // Asked once when the tab is built, then every little while for as long as Settings is open.
  async function watchRequests() {
    if (gone()) return;
    try {
      await askRequests();
    } catch (error) {
      logProblem("reading join requests failed", error);
    }
    setTimeout(watchRequests, REQUESTS_MS);
  }
  setTimeout(watchRequests, 0);

  return { button: open, box, requests };
}
