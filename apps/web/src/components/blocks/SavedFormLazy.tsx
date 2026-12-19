"use client";

import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import type { FormRenderOptions } from "@bs/blocks";

/** Loads a saved form after the page is up so its code is not part of every page's JavaScript; the placeholder holds the space. */
export function SavedFormLazy({ options }: { options: FormRenderOptions }) {
  const [Form, setForm] = useState<ComponentType<{ options: FormRenderOptions }> | null>(null);
  useEffect(() => {
    void import("./SavedFormClient.tsx").then((m) => setForm(() => m.SavedFormClient));
  }, []);
  return Form ? <Form options={options} /> : <div aria-hidden className="bsb-cf-skel" />;
}
