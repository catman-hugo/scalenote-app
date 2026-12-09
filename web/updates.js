// Looking for a newer version. The only thing this file does with the network is one GET of
// the public list of releases on GitHub. It sends no vault data, no cookies and no referrer,
// and everything that comes back is treated as untrusted: size-limited, checked, and only
// ever shown as plain text (never as html).

export const RELEASES_URL = "https://api.github.com/repos/catman-hugo/scalenote-app/releases?per_page=8";
// The only addresses a "download" button may open.
export const RELEASE_PAGE = "https://github.com/catman-hugo/scalenote-app/releases";
/** The code, its licence and the extra terms (NOTICE.md), opened from Settings, About. */
export const SOURCE_PAGE = "https://github.com/catman-hugo/scalenote-app";
// The list was 525 KB with 20 releases (each with its files), over the old 512 KB limit, which broke the check in 0.8.5/0.8.6. Eight releases are about 210 KB; the limit is doubled to leave room.
export const MAX_RESPONSE_BYTES = 1024 * 1024;
export const MAX_NOTES_CHARS = 8000;
export const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;

/** "v1.2.3" or "1.2.3" becomes [1, 2, 3]. Anything else (including pre-release tags) is null. */
export function parseVersion(text) {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(text || "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function compareVersions(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

/** The address to open for a release: its own page if GitHub's answer is the expected kind of address, else the list. */
export function safeReleaseUrl(value) {
  return typeof value === "string" && value.length < 300 && value.startsWith(`${RELEASE_PAGE}/`) && !/[\s"'<>\\]/.test(value) ? value : RELEASE_PAGE;
}

/** Which kind of system this is, from the browser's own description. Only used to pick a file to offer. */
export function platformOf(userAgent) {
  const text = String(userAgent || "");
  // Android's web view also says "Linux", so it is checked first.
  if (/android/i.test(text)) return "android";
  if (/windows/i.test(text)) return "windows";
  if (/linux/i.test(text)) return "linux";
  return "other";
}

// The release file that suits each system, best first. Linux has none on purpose: a program cannot
// tell whether this is a .deb, .rpm or AppImage system, and the wrong one is worse than the list.
const FILE_ENDINGS = { android: [".apk"], windows: [".msi", "-setup.exe"], linux: [], other: [] };

/**
 * The direct download address of the file that suits `platform`, or null. Only an address that
 * really is a file of this project's releases is accepted (the same rule as the release page).
 */
export function pickDownload(assets, platform) {
  if (!Array.isArray(assets)) return null;
  for (const ending of FILE_ENDINGS[platform] || []) {
    for (const asset of assets) {
      if (!asset || typeof asset !== "object" || (asset.state && asset.state !== "uploaded")) continue;
      const url = asset.browser_download_url;
      if (typeof asset.name !== "string" || !asset.name.toLowerCase().endsWith(ending)) continue;
      if (typeof url === "string" && url.length < 400 && url.startsWith(`${RELEASE_PAGE}/download/`) && !/[\s"'<>\\]/.test(url)) return url;
    }
  }
  return null;
}

/**
 * The newest published release (not a draft) that is newer than `current`, or null.
 * Pre-releases count on purpose: until version 1.0 every release is a test build labelled
 * pre-release, so skipping them meant the check never found anything. Tags that are not a plain
 * x.y.z number are still ignored.
 */
export function newestRelease(list, current, platform = "other") {
  const have = parseVersion(current);
  if (!have || !Array.isArray(list)) return null;
  let best = null;
  for (const item of list) {
    if (!item || typeof item !== "object" || item.draft === true) continue;
    const version = parseVersion(item.tag_name);
    if (!version || compareVersions(version, have) <= 0) continue;
    if (best && compareVersions(version, best.parsed) <= 0) continue;
    best = {
      parsed: version,
      version: version.join("."),
      url: safeReleaseUrl(item.html_url),
      downloadUrl: pickDownload(item.assets, platform),
      notes: typeof item.body === "string" ? item.body.slice(0, MAX_NOTES_CHARS) : "",
    };
  }
  if (!best) return null;
  const { parsed, ...release } = best;
  return release;
}

// Reads at most `max` bytes of the answer, so a huge or endless reply cannot fill memory.
export async function readLimited(response, max = MAX_RESPONSE_BYTES) {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new Error("update list too large");
  if (!response.body || !response.body.getReader) {
    const text = await response.text();
    if (text.length > max) throw new Error("update list too large");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) {
      await reader.cancel();
      throw new Error("update list too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(bytes);
}

/** Resolves to { release } (a newer one, with `downloadUrl` set when a file for `platform` exists) or { release: null }. Rejects when GitHub cannot be reached or answers oddly. */
export async function checkForUpdate({ current, platform = "other", fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(RELEASES_URL, {
      method: "GET",
      headers: { Accept: "application/vnd.github+json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`update list answered ${response.status}`);
    const list = JSON.parse(await readLimited(response));
    return { release: newestRelease(list, current, platform) };
  } finally {
    clearTimeout(timer);
  }
}

export function shouldCheck({ enabled, lastCheck, now = Date.now() }) {
  if (!enabled) return false;
  return !(Number.isFinite(lastCheck) && lastCheck > 0 && now - lastCheck < CHECK_EVERY_MS && now >= lastCheck);
}
