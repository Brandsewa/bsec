"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { RailSliderModel, RunwayLookbookModel } from "@bs/blocks";

/**
 * Loads the Lookbook code only on pages that have the block, after they are up. Until then (and without script) the
 * server-rendered pictures and links are shown.
 */
export function RunwayLookbookLazy({ model, fallback }: { model: RunwayLookbookModel; fallback: ReactNode }) {
  const [View, setView] = useState<ComponentType<{ model: RunwayLookbookModel }> | null>(null);
  useEffect(() => {
    void import("./RunwayLookbookClient.tsx").then((m) => setView(() => m.RunwayLookbookClient));
  }, []);
  return View ? <View model={model} /> : fallback;
}

export function RailSliderLazy({ model, fallback }: { model: RailSliderModel; fallback: ReactNode }) {
  const [View, setView] = useState<ComponentType<{ model: RailSliderModel }> | null>(null);
  useEffect(() => {
    void import("./RailSliderClient.tsx").then((m) => setView(() => m.RailSliderClient));
  }, []);
  return View ? <View model={model} /> : fallback;
}
