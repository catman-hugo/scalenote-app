// Pages inside a page (1.0.6). A subpage is an ordinary page in a folder that has the same name
// as the page above it and lies beside it:
//
//   Biology.md
//   Biology/Cells.md      a page inside Biology
//
// So nothing new is written into the notes, every other program sees plain folders, and a device
// with an older ScaleNote shows the same files as a page and a folder. Only the page list draws
// the two as one. No screen code, so the tests can load it.

const stemOf = (path) => path.replace(/\.md$/i, "");

/** The path of the folder that holds a page's subpages, or null when it has none here. */
export function subpageFolder(entries, path) {
  if (!/\.md$/i.test(path)) return null;
  const wanted = stemOf(path);
  return entries.some((e) => e.kind === "folder" && e.path === wanted && !e.missing) ? wanted : null;
}

/** The page a page lies in, or null. `fixed`: folders that never belong to a page (the inbox). */
export function parentPage(paths, path, fixed = []) {
  const slash = path.lastIndexOf("/");
  if (slash === -1) return null;
  const folder = path.slice(0, slash);
  if (fixed.includes(folder)) return null;
  return paths.find((p) => /\.md$/i.test(p) && stemOf(p) === folder) || null;
}

/**
 * The page list with every folder that belongs to a page drawn inside that page: the page gets
 * the folder's children and the folder itself as `folder`. The nodes given are not changed.
 */
export function nestSubpages(nodes, fixed = []) {
  const pages = new Map(nodes.filter((n) => n.kind !== "folder" && /\.md$/i.test(n.path)).map((n) => [stemOf(n.path), n]));
  const owned = new Map(nodes.filter((n) => n.kind === "folder" && pages.has(n.path) && !fixed.includes(n.path)).map((n) => [n.path, n]));
  return nodes
    .filter((n) => !owned.has(n.path))
    .map((n) => {
      const folder = n.kind === "folder" ? null : owned.get(stemOf(n.path));
      if (folder) return { ...n, folder, children: nestSubpages(folder.children, fixed) };
      return n.children.length ? { ...n, children: nestSubpages(n.children, fixed) } : n;
    });
}

/**
 * What a page's rename or move means for the pages: [{ oldPath, newPath }], the page itself
 * first and then its subpages. `folder` is its subpage folder or null.
 */
export function movedPages(paths, oldPath, newPath, folder) {
  const inside = folder ? paths.filter((p) => p.startsWith(`${folder}/`)) : [];
  return [{ oldPath, newPath }, ...inside.map((p) => ({ oldPath: p, newPath: stemOf(newPath) + p.slice(folder.length) }))];
}
