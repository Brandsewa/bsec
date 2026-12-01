"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The copy icon button on a coupon card (Modern Web Guidance `copy-button`): copies the code, swaps the icon for a tick and
 * shows "Copied" (or "Copy failed" when the browser refuses clipboard access) in a small bubble that is also the live region,
 * so sighted and screen reader users get the same message. The bubble sits outside the button, because a button's children
 * are not reliably announced. Repeat clicks restart the timer instead of stacking them; the button is never disabled.
 */
export function CouponCopy({ code, children }: { code: string; children?: React.ReactNode }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const copy = async () => {
    // Clipboard access can be refused (permissions, an insecure page): show that too, not a false "Copied".
    const ok = await navigator.clipboard.writeText(code).then(
      () => true,
      () => false,
    );
    if (timer.current) clearTimeout(timer.current);
    setState(ok ? "copied" : "failed");
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  return (
    <span className="bs-copy-wrap">
      <button type="button" onClick={() => void copy()} aria-label={`Copy code ${code}`} data-copied={state === "copied"} className="bs-copy">
        {children}
      </button>
      <span role="status" className="bs-copy-tip" data-shown={state !== "idle"}>
        {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}
