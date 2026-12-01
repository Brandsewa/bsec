"use client";

import { useEffect, type RefObject } from "react";

/**
 * Keeps `aria-invalid` and the error text link in step with the CSS `:user-invalid` state for every field in a form
 * (Modern Web Guidance `required-field-feedback`, `validate-input-after-interaction`). `:user-invalid` only matches once the
 * shopper has changed and left a field, or tried to submit, so errors never appear while they are still typing.
 *
 * Each field names its error message with `data-error="<id>"`; the id is listed in `aria-describedby` only while the error
 * shows (text that `aria-describedby` points at is read even when hidden). An error that appears on blur is announced
 * through one polite live region, half a second later so it does not talk over the next field. After a failed submit the
 * browser focuses the first invalid field, which reads its error, so those are not announced again.
 */
export function useUserInvalidAria(formRef: RefObject<HTMLFormElement | null>) {
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const isField = (el: EventTarget | null): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;

    const announcer = document.createElement("div");
    announcer.setAttribute("aria-live", "polite");
    announcer.className = "sr-only";
    form.append(announcer);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;

    const linkError = (el: HTMLElement, shown: boolean) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") ?? "").split(/\s+/).filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };
    const announceError = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => {
      const error = el.dataset.error ? document.getElementById(el.dataset.error) : null;
      if (!error) return;
      const label = el.labels?.[0]?.textContent?.replace(/\s*\*\s*$/, "").trim();
      if (timer) clearTimeout(timer);
      announcer.textContent = "";
      announcedField = el;
      timer = setTimeout(() => {
        announcer.textContent = `${label ? `${label}: ` : ""}${error.textContent?.trim() ?? ""}`;
      }, 500);
    };

    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    const sync = (target: EventTarget | null, announce = false) => {
      if (!isField(target) || !form.contains(target)) return;
      const el = target;
      if (el.matches(":user-invalid")) {
        if (announce && !announced.has(el)) {
          announceError(el);
          announced.add(el);
        }
        el.setAttribute("aria-invalid", "true");
        linkError(el, true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute("aria-invalid") !== "true") {
        el.setAttribute("aria-invalid", "false");
        linkError(el, false);
        flagged.delete(el);
        announced.delete(el);
        if (announcedField === el) {
          if (timer) clearTimeout(timer);
          announcer.textContent = "";
        }
      }
    };

    for (const el of Array.from(form.elements)) sync(el);
    const onBlur = (e: Event) => sync(e.target, true);
    const onInput = (e: Event) => {
      if ((e.target as Element | null)?.hasAttribute?.("aria-invalid")) sync(e.target);
    };
    const onChange = (e: Event) => sync(e.target, true);
    // A failed submit fires "invalid" (which does not bubble) on every failing field, touched or not.
    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) announced.add(e.target);
      // :user-invalid starts matching after the submit attempt, so check once the event has finished.
      setTimeout(() => sync(e.target));
    };
    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("change", onChange, true);
    form.addEventListener("invalid", onInvalid, true);
    return () => {
      if (timer) clearTimeout(timer);
      announcer.remove();
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onChange, true);
      form.removeEventListener("invalid", onInvalid, true);
    };
  }, [formRef]);
}
