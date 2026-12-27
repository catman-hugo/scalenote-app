// Fails the build when the list of releases the app asks GitHub for gets too big.
//
// Why: the app refuses an answer over MAX_RESPONSE_BYTES. In 0.8.5 the answer passed the limit
// of that time, so no copy could see an update and everyone had to download by hand. The check
// here trips at half the limit, long before that can happen again. It asks for exactly what the
// app asks for, with the app's own address and limit.
//
// Run with: node scripts/check-release-list.mjs
import { fileURLToPath } from "node:url";
import { MAX_RESPONSE_BYTES, RELEASES_URL } from "../web/updates.js";

export function judge(bytes, limit = MAX_RESPONSE_BYTES) {
  const percent = Math.round((bytes / limit) * 100);
  return { ok: bytes <= limit / 2, text: `the release list is ${bytes} bytes, ${percent}% of what the app accepts` };
}

async function main() {
  const headers = { Accept: "application/vnd.github+json" };
  // Only so that a shared build machine is not turned away for asking too often.
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  let bytes;
  try {
    const response = await fetch(RELEASES_URL, { headers, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`answered ${response.status}`);
    bytes = (await response.arrayBuffer()).byteLength;
  } catch (error) {
    // GitHub being unreachable says nothing about the size, so it does not stop the build.
    console.log(`::warning::the release list could not be measured: ${error.message}`);
    return;
  }
  const result = judge(bytes);
  if (result.ok) return console.log(result.text);
  console.log(`::error::${result.text}. Make releases smaller or ask for fewer (web/updates.js) before shipping.`);
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
