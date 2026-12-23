import { isUuid } from "@bs/blocks";

/**
 * A library theme's pictures are demonstration content from the platform's own library. A store gets the layout
 * without them: every picture becomes an empty slot it fills with its own.
 */
export function stripDemoMedia<T>(document: T): T {
  const walk = (node: unknown, inList: boolean): unknown => {
    if (Array.isArray(node)) return node.map((v) => walk(v, true));
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (/mediaids$/i.test(key) && Array.isArray(value)) out[key] = value.filter((v) => !isUuid(v));
      // A list item (gallery picture, slide) must keep its picture key, so it holds a value nothing resolves.
      else if (/mediaid$/i.test(key) && isUuid(value)) {
        if (inList) out[key] = "placeholder";
      } else out[key] = walk(value, false);
    }
    return out;
  };
  return walk(document, false) as T;
}
