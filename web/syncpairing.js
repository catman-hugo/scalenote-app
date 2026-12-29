// The pairing part of the Sync tab: this device's fingerprint, the paired devices, showing a
// code for another device to enter, entering a code from another device, and the activity list.
//
// While a code is shown the screen asks Rust for the state once a second, so the countdown and
// "paired" show up without a button. When the Settings window closes, the code is stopped at
// once so the device does not keep listening for pairings nobody can see.

import { BackendError, backend } from "./backend.js";
import { openConflictReview } from "./conflictreview.js";
import { groupCode, timeLeftText } from "./syncpairrules.js";
import { peerControls } from "./syncrun.js";
import { readerChoices, readerPairing } from "./readerpairing.js";
import { serverJoin } from "./serverjoin.js";
import { strings } from "./strings.js";

// The sync service keeps its times in UTC ("2026-11-25T09:15:47Z"); they are shown in this
// device's own time ("2026-11-25 10:15:47"). A time that cannot be read is shown as it came.
export function localStamp(iso) {
  const date = new Date(String(iso || ""));
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(String(iso || "")) || Number.isNaN(date.getTime())) return String(iso || "").replace("T", " ").replace("Z", " UTC");
  const two = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
}

const POLL_MS = 1000;
// With only the code typed, this many devices showing a code are tried. Each wrong code costs the
// device it was tried on one of its three attempts, so the list stays short.
const MAX_TRIES = 4;

// The last part of a folder path, for showing ("C:\\Users\\bob\\Notes" and "/home/bob/Notes" both give "Notes").
function folderName(path) {
  const parts = String(path).split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || String(path);
}

function fill(template, values) {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
}

function errorSentence(error) {
  const code = error instanceof BackendError ? error.code : "unknown";
  return strings.errors[code] || strings.errors.unknown;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, onClick, primary) {
  const node = element("button", text, primary ? "primary" : "");
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

/**
 * A line that holds an address of a device. The address stays hidden until Show is pressed, so a
 * screenshot or a shared screen does not give it away by accident; Copy works without showing it.
 * `set(template, address)` fills it (the template's {address}); it is drawn again every second
 * while a code shows, so only the words change and the buttons keep the focus.
 */
function addressLine(id, logProblem) {
  const s = strings.settings;
  const row = element("p", "", "setting-hint pair-address");
  if (id) row.id = id;
  const text = element("span");
  let template = "";
  let address = "";
  let shown = false;
  const draw = () => {
    text.textContent = fill(template, { address: shown ? address : s.addressHidden });
    toggle.textContent = shown ? s.addressHide : s.addressShow;
    toggle.setAttribute("aria-pressed", String(shown));
  };
  const toggle = button("", () => {
    shown = !shown;
    draw();
  });
  toggle.className = "pair-address-show";
  const copy = button(s.addressCopy, async () => {
    try {
      await navigator.clipboard.writeText(address);
      copy.textContent = s.addressCopied;
    } catch (error) {
      logProblem("copying an address failed", error);
      copy.textContent = s.addressCopyFailed;
    }
    setTimeout(() => (copy.textContent = s.addressCopy), 2000);
  });
  copy.className = "pair-address-copy";
  row.append(text, toggle, copy);
  row.set = (nextTemplate, nextAddress) => {
    template = nextTemplate;
    address = nextAddress;
    draw();
  };
  return row;
}

function activityLine(event) {
  const s = strings.settings;
  const synced = event.changed > 0 ? s.activitySynced : s.activitySyncedNone;
  const template = { paired: s.activityPaired, refused: s.activityRefused, removed: s.activityRemoved, synced, syncFailed: s.activitySyncFailed }[event.kind];
  return fill(template || "{when}", { when: localStamp(event.when), name: event.name, changed: event.changed });
}

/** Returns the rows to append to the Sync tab. `isOn()` says whether the switch is on. */
/**
 * The Sync tab (0.5.8 layout): the paired devices first, then the buttons to pair one, the code or
 * the fields to enter one (hidden until asked for), Pause and conflict copies, then this device
 * (`deviceRows`: the on switch and the name, from main.js) and the activity list. What sync does
 * and what the app contacts is on the Privacy tab (privacyRows).
 */
export function pairingRows(logProblem, { onVaultChanged = async () => {}, wifi = null, deviceRows = [] } = {}) {
  const s = strings.settings;
  const message = element("p", "", "setting-hint");
  message.id = "pairMessage";
  message.setAttribute("role", "status");

  const fingerprint = element("p", "", "setting-hint");
  fingerprint.id = "pairFingerprint";
  // This device's address on each network it is on (home Wi-Fi, a hotspot), for typing on
  // another device nearby; shown above the Tailscale line.
  const localText = addressLine("pairLocalAddress", logProblem);
  // This device's Tailscale address, or a short note on what Tailscale is for (tailscale.rs).
  const tailscaleText = addressLine("pairTailscale", logProblem);
  const tailscaleOff = element("p", s.tailscaleOff, "setting-hint");
  tailscaleOff.id = "pairTailscaleOff";
  const list = element("ul", "", "pair-list");
  list.id = "pairList";
  const activity = element("ul", "", "pair-list");
  activity.id = "pairActivity";

  const codeBox = element("div", "", "pair-code-box");
  codeBox.id = "pairCodeBox";
  codeBox.hidden = true;
  const codeText = element("p", "", "pair-code");
  codeText.id = "pairCode";
  const addressText = addressLine("pairAddressText", logProblem);
  const noAddress = element("p", `${s.pairAddress}: ${s.pairNoAddress}`, "setting-hint");
  noAddress.id = "pairNoAddress";
  const codeTailscale = addressLine("pairCodeTailscale", logProblem);
  const leftText = element("p", "", "setting-hint");
  leftText.id = "pairLeft";
  codeBox.append(element("p", s.pairShow, "setting-hint"), codeText, addressText, noAddress, codeTailscale, leftText);

  // Pairing a 3DS by QR code (readerpairing.js); and each 3DS's list of pages, kept between
  // redraws of the list so an open list stays open.
  const readerPair = readerPairing({ logProblem, errorSentence, onPaired: () => refresh() });
  const readerBoxes = new Map();
  // Finding a home server and letting new devices into one (serverjoin.js).
  const servers = serverJoin({ logProblem, errorSentence, onPaired: () => afterSync(null) });
  // Each paired device's address line, kept so a shown address stays shown over a redraw.
  const peerAddresses = new Map();
  let pairing = false;
  let knownPeers = null;
  let timer = null;
  let removing = null;
  // The device whose "move to this folder" button was pressed once (a second press does it).
  let moving = null;
  let paused = false;
  let lastStatus = null;

  const startButton = button(s.pairStart, () => start());
  startButton.id = "pairStart";
  const stopButton = button(s.pairStop, () => stop(s.pairEnded));
  stopButton.id = "pairStop";
  stopButton.hidden = true;

  const address = element("input");
  address.type = "text";
  address.id = "pairJoinAddress";
  address.maxLength = 255;
  address.autocomplete = "off";
  address.placeholder = s.pairAddressExample;
  const code = element("input");
  code.type = "text";
  code.id = "pairJoinCode";
  code.maxLength = 12;
  code.inputMode = "numeric";
  code.autocomplete = "off";
  const joinButton = button(s.pairJoin, () => join());
  joinButton.id = "pairJoin";

  const pauseButton = button(s.pauseButton, async () => {
    try {
      await backend.syncSetPaused(!paused);
      await refresh();
      document.dispatchEvent(new Event("scalenote-sync-changed"));
    } catch (error) {
      logProblem("pausing sync failed", error);
      message.textContent = errorSentence(error);
    }
  });
  pauseButton.id = "syncPause";
  const pausedHint = element("p", s.pausedHint, "setting-hint");
  pausedHint.id = "syncPausedHint";
  pausedHint.hidden = true;
  const conflictsButton = button(s.conflictsOpen, () => openConflictReview({ logProblem, onSettled: onVaultChanged }));
  conflictsButton.id = "conflictsOpen";

  const labelled = (text, input) => {
    const row = element("label", "", "setting-row pair-field");
    row.append(element("span", text, "setting-label"), input);
    return row;
  };

  function showPeers(peers) {
    list.replaceChildren();
    if (peers.length === 0) {
      list.append(element("li", s.pairNone));
      return;
    }
    for (const peer of peers) {
      const item = element("li", "", "pair-peer");
      const head = element("div", "", "pair-item");
      const text = element("span", peer.name, "pair-name");
      const remove = button(removing === peer.id ? s.pairRemoveConfirm : s.pairRemove, async () => {
        if (removing !== peer.id) {
          removing = peer.id;
          showPeers(peers);
          return;
        }
        removing = null;
        try {
          await backend.syncRemovePeer(peer.id);
          await refresh();
        } catch (error) {
          logProblem("removing a paired device failed", error);
          message.textContent = errorSentence(error);
        }
      });
      remove.className = "pair-remove";
      head.append(text, remove);
      const stamp = localStamp(peer.lastSync);
      const when = peer.lastSync ? (peer.lastChanged > 0 ? fill(s.pairLastSync, { when: stamp, n: peer.lastChanged }) : fill(s.pairLastSyncPlain, { when: stamp })) : peer.hasHistory ? "" : s.pairNeverSynced;
      item.append(head, element("p", peer.fingerprint, "setting-hint pair-fingerprint"));
      if (peer.reader) {
        // A 3DS syncs by itself and only reads: no sync buttons here, only what it gets.
        if (!readerBoxes.has(peer.id)) readerBoxes.set(peer.id, readerChoices(peer, { logProblem, errorSentence }));
        item.append(readerBoxes.get(peer.id));
        list.append(item);
        continue;
      }
      if (when) item.append(element("p", when, "setting-hint pair-last"));
      // The version the device reported at the last sync. An older one is said plainly, since it may lack newer fixes.
      if (peer.version) item.append(element("p", fill(peer.olderVersion ? s.pairVersionOlder : s.pairVersion, { v: peer.version }), "setting-hint pair-version"));
      // Learned from the device itself at a sync; used when it cannot be found on this network.
      if (peer.tailscale) {
        if (!peerAddresses.has(peer.id)) peerAddresses.set(peer.id, addressLine("", logProblem));
        const line = peerAddresses.get(peer.id);
        line.classList.add("pair-tailscale");
        line.set(s.pairPeerTailscale, peer.tailscale);
        item.append(line);
      }
      // Each paired device belongs to one notes folder here. Shown by its folder name; when it
      // is another folder than the open one, the device does not sync now, and it can be moved.
      if (peer.folder) {
        const name = folderName(peer.folder);
        const line = element("p", fill(peer.otherFolder ? s.pairFolderOther : s.pairFolder, { folder: name }), "setting-hint pair-folder");
        line.title = peer.folder;
        item.append(line);
        if (peer.otherFolder) {
          const move = button(moving === peer.id ? s.pairMoveConfirm : s.pairMove, async () => {
            if (moving !== peer.id) {
              moving = peer.id;
              showPeers(peers);
              return;
            }
            moving = null;
            try {
              await backend.syncTieToOpenFolder(peer.id);
              await refresh();
            } catch (error) {
              logProblem("moving a paired device to this folder failed", error);
              message.textContent = errorSentence(error);
            }
          });
          move.className = "pair-move";
          item.append(move);
        }
      }
      item.append(peerControls(peer, { logProblem, paused, wifi, done: afterSync }));
      list.append(item);
    }
  }

  // After a sync or a rename: show the new state here, tell the status line and the page list.
  async function afterSync(report) {
    await refresh();
    document.dispatchEvent(new Event("scalenote-sync-changed"));
    if (report && report.sent + report.received + report.deletedHere + report.deletedThere + report.conflicts + (report.folders || 0) > 0) await onVaultChanged();
  }

  // This device's addresses with the port, as they are typed on another device. A phone that
  // makes a hotspot has an address there besides its main one: all are given.
  function addressesOf(status) {
    return status.addresses?.length ? status.addresses : status.address ? [status.address] : [];
  }
  function joinedAddresses(status) {
    return addressesOf(status).map((a) => `${a}:${status.listeningPort ?? ""}`).join(s.pairAddressOr);
  }

  function showStatus(status) {
    lastStatus = status;
    paused = status.paused;
    pauseButton.textContent = paused ? s.resumeButton : s.pauseButton;
    pausedHint.hidden = !paused;
    fingerprint.textContent = `${s.pairThisDevice}: ${status.fingerprint}`;
    const addresses = addressesOf(status);
    localText.set(s.localAddress, joinedAddresses(status));
    localText.hidden = addresses.length === 0;
    tailscaleText.set(s.tailscaleOn, status.tailscale || "");
    tailscaleText.hidden = !status.tailscale;
    tailscaleOff.hidden = Boolean(status.tailscale);
    showPeers(status.peers);
    activity.replaceChildren();
    if (status.events.length === 0) activity.append(element("li", s.activityNone));
    for (const event of status.events) activity.append(element("li", activityLine(event)));
    // A device that paired while the code was showing: say so and close the code.
    if (pairing && knownPeers !== null && status.peers.length > knownPeers) {
      const newest = status.peers[status.peers.length - 1];
      showEnded(fill(s.pairDone, { name: newest.name }));
    } else if (pairing && status.pairingSecondsLeft == null) {
      showEnded(s.pairEnded);
    } else if (pairing) {
      leftText.textContent = fill(s.pairLeft, { time: timeLeftText(status.pairingSecondsLeft) });
    }
    knownPeers = status.peers.length;
  }

  function showEnded(text) {
    pairing = false;
    codeBox.hidden = true;
    stopButton.hidden = true;
    startButton.hidden = false;
    message.textContent = text;
  }

  async function refresh() {
    try {
      showStatus(await backend.syncStatus());
    } catch (error) {
      logProblem("reading the sync status failed", error);
      message.textContent = errorSentence(error);
      startButton.disabled = true;
      joinButton.disabled = true;
      stopTimer();
    }
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function watch() {
    stopTimer();
    timer = setInterval(() => {
      // Settings was closed: stop showing the code, so nothing keeps listening unseen.
      if (!list.isConnected || !list.closest("dialog")?.open) {
        stopTimer();
        if (pairing) stop(null);
        return;
      }
      refresh();
    }, POLL_MS);
  }

  async function start() {
    message.textContent = "";
    try {
      const fresh = await backend.syncStartPairing();
      const status = await backend.syncStatus();
      pairing = true;
      knownPeers = status.peers.length;
      codeText.textContent = groupCode(fresh);
      const known = addressesOf(status).length > 0;
      addressText.set(`${s.pairAddress}: {address}`, joinedAddresses(status));
      addressText.hidden = !known;
      noAddress.hidden = known;
      // From another network (a school network, mobile data) only the Tailscale address can reach this device.
      codeTailscale.set(s.pairCodeTailscale, status.tailscale || "");
      codeTailscale.hidden = !status.tailscale;
      codeBox.hidden = false;
      stopButton.hidden = false;
      startButton.hidden = true;
      showStatus(status);
      watch();
    } catch (error) {
      logProblem("starting pairing failed", error);
      message.textContent = errorSentence(error);
    }
  }

  async function stop(text) {
    try {
      await backend.syncStopPairing();
    } catch (error) {
      logProblem("stopping pairing failed", error);
    }
    if (text !== null) showEnded(text);
    else pairing = false;
  }

  // With no address typed: look for devices showing a code on this network and try the code on
  // them. Returns the paired device's name, or null when no device was found.
  async function joinNearby(digits) {
    joinButton.textContent = s.pairFinding;
    // Devices not paired yet come first; a paired one is still tried, since the other side may
    // have removed this device.
    const found = [...(await backend.syncFind())].sort((a, b) => Number(a.paired) - Number(b.paired)).slice(0, MAX_TRIES);
    if (found.length === 0) return null;
    joinButton.textContent = s.pairJoining;
    let failed = null;
    for (const device of found) {
      try {
        return await backend.syncJoin(device.address, digits);
      } catch (error) {
        // "Did not accept the code" says more than a device that could not be reached.
        if (!failed || error.code === "pair_refused") failed = error;
      }
    }
    throw failed;
  }

  function showAddressField(show) {
    addressRow.hidden = !show;
    typeAddress.hidden = show;
  }

  async function join() {
    if (joinButton.disabled) return;
    message.textContent = "";
    const digits = code.value.replace(/\s+/g, "");
    if (!/^\d{8}$/.test(digits)) {
      message.textContent = strings.errors.pair_bad_code;
      return;
    }
    const typed = addressRow.hidden ? "" : address.value.trim();
    joinButton.disabled = true;
    joinButton.textContent = s.pairJoining;
    try {
      const name = typed ? await backend.syncJoin(typed, digits) : await joinNearby(digits);
      if (name === null) {
        message.textContent = s.pairNotFound;
        showAddressField(true);
        return;
      }
      code.value = "";
      message.textContent = fill(s.pairDone, { name });
      await refresh();
    } catch (error) {
      logProblem("pairing failed", error);
      message.textContent = errorSentence(error);
      showAddressField(true);
    } finally {
      joinButton.disabled = false;
      joinButton.textContent = s.pairJoin;
    }
  }

  // The timer only runs while a code is shown (see start); otherwise the list is read once.
  refresh();

  // Entering a code from another device: the fields only show when asked for.
  const joinBox = element("div", "", "pair-join-box");
  joinBox.id = "pairJoinBox";
  joinBox.hidden = true;
  const addressRow = labelled(s.pairAddressLabel, address);
  addressRow.id = "pairAddressRow";
  const typeAddress = button(s.pairTypeAddress, () => {
    showAddressField(true);
    address.focus();
  });
  typeAddress.id = "pairTypeAddress";
  showAddressField(false);
  for (const input of [code, address]) {
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      join();
    });
  }
  const joinActions = element("div", "", "pair-actions");
  joinActions.append(joinButton, typeAddress);
  joinBox.append(element("p", s.pairJoinHint, "setting-hint"), labelled(s.pairCodeLabel, code), addressRow, joinActions);
  const joinOpen = button(s.pairEnterCode, () => {
    joinBox.hidden = !joinBox.hidden;
    if (!joinBox.hidden) code.focus();
  });
  joinOpen.id = "pairJoinOpen";
  const pairActions = element("div", "", "pair-actions");
  pairActions.append(startButton, stopButton, joinOpen, servers.button, readerPair.button);
  const moreActions = element("div", "", "pair-actions");
  moreActions.append(pauseButton, conflictsButton);

  return [
    element("h3", s.pairHeading, "setting-heading"),
    servers.requests,
    list,
    pairActions,
    servers.box,
    codeBox,
    joinBox,
    ...readerPair.rows,
    message,
    moreActions,
    pausedHint,
    element("h3", s.thisDeviceHeading, "setting-heading"),
    ...deviceRows,
    fingerprint,
    localText,
    tailscaleText,
    tailscaleOff,
    element("h3", s.activityHeading, "setting-heading"),
    activity,
  ];
}

/** The Privacy tab's statement of everything the app contacts on the network. Text only. */
export function privacyRows() {
  const s = strings.settings;
  return [element("h3", s.netHeading, "setting-heading"), ...[s.netUpdates, s.netAnnounce, s.netSync, s.netAssistant, s.netNothing].map((line) => element("p", line, "setting-hint net-statement"))];
}
