/** Eager part of the dashboard command kit. The palette views are separate subpaths so apps can lazy-load them. */
export * from "./logic.ts";
export { PALETTE_TEST_ID, useDebounced, useShortcuts, type UseShortcutsOptions } from "./use-shortcuts.ts";
export { SearchTrigger, SequenceHint } from "./trigger.tsx";
