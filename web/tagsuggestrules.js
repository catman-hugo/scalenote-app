// What the "#" suggestions offer for the letters typed so far. No editor code in here, so the
// tests can load it on their own.
//
// `list` is what buildTagList (tagindex.js) gives: every tag with the pages that have it. Only tags
// that already exist are offered (nothing is invented and nothing is looked up anywhere else), the
// ones used on the most pages first.

import { isTagName } from "./tagrules.js";

export const SUGGEST_ROWS = 8;

// Letters typed after the "#" that can still become a tag name. A bare number such as "1" is not
// a whole tag name yet but is the start of one ("#1984-notes"), so only the characters are checked.
const typedOk = (typed) => typed.length > 0 && (isTagName(typed) || isTagName(`${typed}a`));

/**
 * Up to `limit` tags that start with `typed` (no regard to case), as `{ name, count }` where `count`
 * is the number of pages. Nothing for an empty `typed` (a lone "#" is the start of a heading as
 * often as of a tag), nothing for letters that cannot be in a tag, and not the tag that has been
 * typed in full: there is nothing left to complete, and Enter should keep making a new line.
 */
export function suggestTags(list, typed, limit = SUGGEST_ROWS) {
  if (!typedOk(typed)) return [];
  const wanted = typed.toLowerCase();
  return list
    .filter((tag) => tag.key.startsWith(wanted) && tag.key !== wanted)
    .sort((a, b) => b.pages.length - a.pages.length || (a.key < b.key ? -1 : 1))
    .slice(0, limit)
    .map((tag) => ({ name: tag.name, count: tag.pages.length }));
}
