"use client";

import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ModalDialog } from "@bs/blocks/native-dialog";
import type { FormRenderOptions } from "@bs/blocks";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { MultiSelectField } from "./MultiSelectField.tsx";

// Same look as the contact form and the checkout fields; the label shrinks to the top once there is text or focus.
const FIELD = "bs-field peer h-12 w-full [text-align:inherit] rounded-lg border px-3 pb-1 pt-5 text-sm text-foreground placeholder-transparent transition-colors hover:border-border focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15";
const AREA = "bs-field peer min-h-32 w-full [text-align:inherit] rounded-lg border px-3 pb-2 pt-6 text-sm text-foreground placeholder-transparent transition-colors hover:border-border focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15";
const FLOAT_LABEL = "pointer-events-none absolute left-3 top-3 origin-left text-sm text-muted-foreground transition-all peer-focus:top-1.5 peer-focus:text-[11px] peer-[:not(:placeholder-shown)]:top-1.5 peer-[:not(:placeholder-shown)]:text-[11px]";
const LABEL_TOP = "pointer-events-none absolute left-3 top-1.5 text-[11px] text-muted-foreground";

interface Done {
  message: string;
  download?: { url: string; label: string } | undefined;
}

/** The working saved form. Posts only the visitor's answers; the server applies the form's own rules. */
function FormBody({ options, onDone }: { options: FormRenderOptions; onDone?: (() => void) | undefined }) {
  const { form } = options;
  const f = form.fields;
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [done, setDone] = useState<Done | null>(null);
  const choices = f.dropdown.options;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const data = new FormData(el);
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/storefront/forms/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: form.handle,
          name: data.get("name") ?? undefined,
          email: data.get("email"),
          phone: data.get("phone") ?? undefined,
          choice: data.getAll("choice").join(", ") || undefined,
          message: data.get("message") ?? undefined,
          honeypot: data.get("website") ?? undefined,
        }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; successMessage?: string; download?: { url: string; label: string } } | null;
      if (!res.ok) throw new Error(body?.error ?? "Could not send this. Please try again.");
      el.reset();
      setPicked([]);
      setDone({ message: body?.successMessage ?? form.successMessage, download: body?.download });
      setState("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send this. Please try again.");
      setState("error");
    }
  }

  if (state === "done" && done) {
    return (
      <div role="status" className="mt-4 grid gap-3 rounded-lg border border-[color-mix(in_srgb,currentColor_20%,transparent)] p-4 text-sm">
        <p>{done.message}</p>
        {done.download ? (
          <a href={done.download.url} download target="_blank" rel="noopener" className="bsb-btn bsb-btn-primary justify-self-start">
            {done.download.label}
          </a>
        ) : null}
        {onDone ? (
          <button type="button" onClick={onDone} className="justify-self-start text-xs underline">
            Close
          </button>
        ) : null}
      </div>
    );
  }

  const align = options.fieldAlign === "center" ? "justify-self-center" : options.fieldAlign === "right" ? "justify-self-end" : "justify-self-start";
  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} className="mt-4 grid gap-3" style={{ textAlign: options.fieldAlign }}>
      {f.name.show ? (
        <div className="relative">
          <input id={`${uid}-name`} name="name" required={f.name.required} maxLength={120} autoComplete="name" placeholder=" " className={FIELD} />
          <label htmlFor={`${uid}-name`} className={FLOAT_LABEL}>{f.name.label}{f.name.required ? " *" : ""}</label>
        </div>
      ) : null}
      <div className="relative">
        <input id={`${uid}-email`} name="email" type="email" required maxLength={254} autoComplete="email" placeholder=" " data-error={`${uid}-email-error`} className={FIELD} />
        <label htmlFor={`${uid}-email`} className={FLOAT_LABEL}>{f.emailLabel} *</label>
        <p id={`${uid}-email-error`} className="bs-field-error">
          <span aria-hidden="true">⚠ </span>Enter an email address, like name@example.com.
        </p>
      </div>
      {f.phone.show ? (
        <div className="relative">
          <input id={`${uid}-phone`} name="phone" type="tel" inputMode="tel" required={f.phone.required} maxLength={20} autoComplete="tel" placeholder=" " className={FIELD} />
          <label htmlFor={`${uid}-phone`} className={FLOAT_LABEL}>{f.phone.label}{f.phone.required ? " *" : ""}</label>
        </div>
      ) : null}
      {f.dropdown.show && choices.length > 0 && f.dropdown.multiple ? (
        <MultiSelectField name="choice" label={f.dropdown.label} choices={choices} selected={picked} onChange={setPicked} fieldClassName={FIELD} />
      ) : f.dropdown.show && choices.length > 0 ? (
        <div className="relative">
          <select id={`${uid}-choice`} name="choice" className={`${FIELD} bs-select appearance-none pr-8`} defaultValue={choices[0]}>
            {choices.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <label htmlFor={`${uid}-choice`} className={LABEL_TOP}>{f.dropdown.label}</label>
        </div>
      ) : null}
      {f.message.show ? (
        <div className="relative">
          <textarea id={`${uid}-message`} name="message" rows={5} required={f.message.required} maxLength={4000} placeholder=" " className={AREA} />
          <label htmlFor={`${uid}-message`} className={FLOAT_LABEL}>{f.message.label}{f.message.required ? " *" : ""}</label>
        </div>
      ) : null}
      {/* Honeypot: hidden from people, filled by bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {state === "error" ? (
        <p role="alert" className="text-sm text-red-600">{error}</p>
      ) : null}
      <button type="submit" disabled={state === "sending"} className={`bsb-btn bsb-btn-primary disabled:opacity-60 ${align}`}>
        {state === "sending" ? "Sending..." : form.submitLabel}
      </button>
      {form.consentText ? <p className="text-xs opacity-70">{form.consentText}</p> : null}
    </form>
  );
}

/** A saved form inline, or behind a button that opens it in a native dialog (focus, Escape and the backdrop come from the browser). */
export function SavedFormClient({ options }: { options: FormRenderOptions }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  if (options.display !== "popup") return <FormBody options={options} />;
  return (
    <div style={{ textAlign: options.fieldAlign }}>
      <button type="button" onClick={() => setOpen(true)} className={`bsb-btn ${options.buttonStyle === "outline" ? "bsb-btn-outline" : "bsb-btn-primary"}`}>
        {options.buttonLabel || "Open form"}
      </button>
      {open ? (
        <ModalDialog
          open
          onClose={() => setOpen(false)}
          labelledBy={titleId}
          testId="saved-form-dialog"
          className="bs-skin m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border-0 bg-background p-0 text-foreground shadow-xl backdrop:bg-black/50"
        >
          <div className="relative max-h-[90dvh] overflow-y-auto p-6 text-left">
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted">
              <span aria-hidden="true">×</span>
            </button>
            <h2 id={titleId} className="pr-10 text-xl font-semibold">{options.heading || options.form.name}</h2>
            {options.description ? <p className="mt-1 text-sm opacity-80">{options.description}</p> : null}
            <FormBody options={{ ...options, fieldAlign: "left" }} onDone={() => setOpen(false)} />
          </div>
        </ModalDialog>
      ) : null}
    </div>
  );
}
