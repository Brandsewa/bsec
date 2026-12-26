"use client";

import { useEffect, useState } from "react";
import { hasSubdivisions, knownRegions, loadRegions, type RegionOption } from "@bs/domain/addresses";

/** The country's states or provinces: `null` while its list downloads, `[]` when addresses there name none. */
export function useRegions(country: string): readonly RegionOption[] | null {
  const [loaded, setLoaded] = useState<{ country: string; options: readonly RegionOption[] } | null>(null);
  const known = knownRegions(country);
  const needsLoad = !known && hasSubdivisions(country);
  useEffect(() => {
    if (!needsLoad) return;
    let live = true;
    void loadRegions(country).then((options) => {
      if (live) setLoaded({ country, options });
    });
    return () => {
      live = false;
    };
  }, [country, needsLoad]);
  if (known) return known;
  if (!needsLoad) return [];
  return loaded?.country === country ? loaded.options : null;
}
