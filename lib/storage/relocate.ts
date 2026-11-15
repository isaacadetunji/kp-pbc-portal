/**
 * Re-root an object path onto a new storage root, keeping the per-engagement
 * `<code>/<folder>/<file>` tail. Object paths look like
 *   PBC/<Client>/<code>/<folder>/<file>
 * so we locate `/<code>/` and splice the new root before the tail. Returns null
 * when the code marker is not present (a path we cannot safely map — skip it).
 *
 * Pure and dependency-free so it can be unit-tested and reused; it lives outside
 * the "use server" action module, whose every export must be an async function.
 */
export function relocatePath(oldPath: string, code: string, newRoot: string): string | null {
  const marker = `/${code}/`;
  const i = oldPath.indexOf(marker);
  if (i === -1) return null;
  return newRoot + oldPath.slice(i + code.length + 1); // newRoot + '/<folder>/<file>'
}
