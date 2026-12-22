import { SLOT_PROP, type BlockInstance } from "@bs/blocks";

/**
 * Carrying a store's customisations onto a newer theme version: a three-way merge of the theme as it was installed
 * (`base`), the store's pages now (`mine`) and the new theme (`theirs`). What the store changed stays; what it left
 * alone follows the theme. Blocks are matched by id.
 */

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => same(a[k], b[k]));
}

/** Setting by setting. Without a base there is no telling what the store changed, so all of its settings win. */
export function mergeSettings(base: unknown, mine: Record<string, unknown>, theirs: Record<string, unknown>): Record<string, unknown> {
  const from = isObject(base) ? base : null;
  const out: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const b = from?.[key];
    const m = mine[key];
    const t = theirs[key];
    let value: unknown;
    if (isObject(m) && isObject(t)) value = mergeSettings(b, m, t);
    else if (from && same(m, b)) value = t;
    else value = m === undefined && !from ? t : m;
    if (value !== undefined) out[key] = value;
  }
  return out;
}

const slot = (b: BlockInstance) => (b.props[SLOT_PROP] ?? []) as BlockInstance[];

export function mergeBlocks(base: BlockInstance[] | undefined, mine: BlockInstance[], theirs: BlockInstance[]): BlockInstance[] {
  if (!base) return mine.length > 0 ? mine : theirs;
  const baseById = new Map(base.map((b) => [b.id, b]));
  const theirsById = new Map(theirs.map((b) => [b.id, b]));
  const mineIds = new Set(mine.map((b) => b.id));

  const out: BlockInstance[] = mine.flatMap((m) => {
    const b = baseById.get(m.id);
    const t = theirsById.get(m.id);
    if (!b) return [m]; // added by the store
    if (!t) return same(m, b) ? [] : [m]; // dropped by the theme; kept only if the store had changed it
    if (t.type !== m.type) return [m];
    const props = mergeSettings(b.props, m.props, t.props);
    // Nested blocks of a layout block are merged block by block, not as one setting.
    if (m.props[SLOT_PROP] || t.props[SLOT_PROP]) props[SLOT_PROP] = mergeBlocks(slot(b), slot(m), slot(t));
    return [{ ...m, version: Math.max(m.version, t.version), props }];
  });

  // Blocks new in this version go after whichever theme neighbour comes before them. A block the store removed
  // is in `base`, so it stays removed.
  theirs.forEach((t, i) => {
    if (baseById.has(t.id) || mineIds.has(t.id)) return;
    const before = theirs
      .slice(0, i)
      .reverse()
      .find((p) => out.some((o) => o.id === p.id));
    out.splice(before ? out.findIndex((o) => o.id === before.id) + 1 : 0, 0, t);
  });
  return out;
}
