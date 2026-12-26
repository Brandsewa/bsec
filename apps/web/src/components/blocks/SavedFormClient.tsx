"use client";

import { PhoneField } from "@/components/forms/PhoneField.tsx";
import { useShopCountry } from "@/lib/shop-country.ts";
import { useId, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ModalDialog } from "@bs/blocks/native-dialog";
import type { FormRenderOptions } from "@bs/blocks";
import { FORM_BORDER_PX, FORM_BUTTON_PAD, FORM_PADDING_PX, FORM_RADIUS_PX, FORM_TEXT_REM } from "@bs/blocks/form-style";
import { useUserInvalidAria } from "@/lib/user-invalid-aria.ts";
import { MultiSelectField } from "./MultiSelectField.tsx";

const px = (n: number) => `${n}px`;
const PAD = Object.fromEntries(Object.entries(FORM_PADDING_PX).map(([k, v]) => [k, px(v)])) as Record<keyof typeof FORM_PADDING_PX, string>;
const RADIUS = Object.fromEntries(Object.entries(FORM_RADIUS_PX).map(([k, v]) => [k, px(v)])) as Record<keyof typeof FORM_RADIUS_PX, string>;
const BORDER = Object.fromEntries(Object.entries(FORM_BORDER_PX).map(([k, v]) => [k, px(v)])) as Record<keyof typeof FORM_BORDER_PX, string>;
const TEXT = Object.fromEntries(Object.entries(FORM_TEXT_REM).map(([k, v]) => [k, `${v}rem`])) as Record<keyof typeof FORM_TEXT_REM, string>;
const BTN = FORM_BUTTON_PAD;

interface Done {
  type: "message" | "download";
  message: string;
  download?: { url: string; label: string } | undefined;
}

/** The working saved form. Posts only the visitor's answers; the server applies the form's own rules and chooses the response. */
function FormBody({ options, onDone }: { options: FormRenderOptions; onDone?: (() => void) | undefined }) {
  const { form } = options;
  const st = form.style;
  const uid = useId();
  const shopCountry = useShopCountry();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  useUserInvalidAria(formRef);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState<Done | null>(null);

  // Empty colours follow the store's theme through the fallbacks.
  const fieldStyle: CSSProperties = {
    ...(st.fieldBg ? { background: st.fieldBg } : null),
    ...(st.inputText ? { color: st.inputText } : null),
    ...(st.fieldBorder ? { borderColor: st.fieldBorder } : null),
    borderWidth: BORDER[st.borderSize],
    fontSize: TEXT[st.inputSize],
    borderRadius: RADIUS[st.radius === "square" ? "square" : "sm"],
  };
  const labelStyle: CSSProperties = { ...(st.labelColor ? { color: st.labelColor } : null), fontSize: TEXT[st.labelSize] };
  // The label sits inside the field like a placeholder and shrinks to the top edge on focus or once there is text, as in the checkout.
  const FIELD = "bs-field peer w-full border bg-background px-3 text-foreground [text-align:inherit] transition-colors placeholder:text-transparent focus:placeholder:[color:var(--sf-ph,rgb(115_115_115))] focus:outline-none focus:ring-2 focus:ring-primary/20";
  const BOX = `${FIELD} h-12 pb-1 pt-5`;
  const FLOAT = "pointer-events-none absolute left-3 top-3.5 origin-left text-[length:var(--lbl)] text-muted-foreground transition-all peer-focus:top-1.5 peer-focus:text-[11px] peer-[:not(:placeholder-shown)]:top-1.5 peer-[:not(:placeholder-shown)]:text-[11px]";
  const TOP = "pointer-events-none absolute left-3 top-1.5 text-[11px] text-muted-foreground";

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    const data = new FormData(el);
    const values: Record<string, string> = {};
    for (const x of form.elements) {
      if (x.type !== "field") continue;
      values[x.id] = x.kind === "dropdown" ? data.getAll(x.id).join(", ") : String(data.get(x.id) ?? "");
    }
    setState("sending");
    setError("");
    try {
      const res = await fetch("/api/storefront/forms/saved", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: form.handle, values, honeypot: data.get("website") ?? undefined }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string; response?: { type: "message" | "download" | "redirect"; message: string; redirectUrl?: string; download?: { url: string; label: string } } } | null;
      if (!res.ok || !body?.response) throw new Error(body?.error ?? "Could not send this. Please try again.");
      const r = body.response;
      if (r.type === "redirect" && r.redirectUrl) {
        if (r.redirectUrl.startsWith("/")) router.push(r.redirectUrl);
        else window.location.assign(r.redirectUrl);
        return;
      }
      el.reset();
      setPicked({});
      setDone({ type: r.type === "download" ? "download" : "message", message: r.message, download: r.download });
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
          <a href={done.download.url} download target="_blank" rel="noopener" className="bsb-btn bsb-btn-primary justify-self-start" style={st.accent ? { background: st.accent, borderColor: st.accent } : undefined}>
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

  const align = st.buttonWidth === "full" ? "w-full justify-center" : st.buttonAlign === "center" ? "justify-self-center" : st.buttonAlign === "right" ? "justify-self-end" : "justify-self-start";
  return (
    <form ref={formRef} onSubmit={(e) => void submit(e)} className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4" style={{ textAlign: options.fieldAlign, ...(st.placeholderColor ? ({ "--sf-ph": st.placeholderColor } as CSSProperties) : null) }}>
      {form.elements.map((x) => {
        const span = x.type === "field" && x.width === "half" ? "col-span-2 sm:col-span-1" : "col-span-2";
        if (x.type === "heading") return <h3 key={x.id} className={`${span} text-lg font-semibold`} style={st.labelColor ? { color: st.labelColor } : undefined}>{x.text}</h3>;
        if (x.type === "paragraph") return <p key={x.id} className={`${span} text-sm opacity-80`} style={st.labelColor ? { color: st.labelColor } : undefined}>{x.text}</p>;
        const id = `${uid}-${x.id}`;
        const star = x.required ? " *" : "";
        const errId = `${id}-error`;
        if (x.kind === "checkbox" || x.kind === "consent") {
          return (
            <label key={x.id} className={`${span} flex items-start gap-2`} style={labelStyle}>
              <input type="checkbox" name={x.id} required={x.required} className="mt-1 size-4" style={{ accentColor: st.checkboxAccent || st.accent || undefined }} />
              <span>{x.label}{star}</span>
            </label>
          );
        }
        const common = { id, name: x.id, required: x.required, placeholder: x.placeholder || " ", style: fieldStyle, "data-error": errId } as const;
        const caption = `${x.label}${star}`;
        const lblStyle: CSSProperties = { ...(st.labelColor ? { color: st.labelColor } : null), ["--lbl" as string]: TEXT[st.labelSize] };
        let control: ReactNode;
        if (x.kind === "long_text" || x.kind === "address") {
          control = (
            <>
              <textarea {...common} className={`${FIELD} min-h-32 pb-2 pt-6`} rows={x.kind === "address" ? 3 : 5} maxLength={4000} />
              <label htmlFor={id} className={FLOAT} style={lblStyle}>{caption}</label>
            </>
          );
        } else if (x.kind === "dropdown" && x.multiple) {
          control = <MultiSelectField name={x.id} label={caption} choices={x.options} selected={picked[x.id] ?? []} onChange={(next) => setPicked({ ...picked, [x.id]: next })} fieldClassName={BOX} />;
        } else if (x.kind === "dropdown") {
          control = (
            <>
              <select id={id} name={x.id} required={x.required} className={`${BOX} bs-select appearance-none pr-8`} style={fieldStyle} defaultValue="">
                <option value="" disabled>{x.placeholder || "Choose..."}</option>
                {x.options.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <label htmlFor={id} className={TOP} style={st.labelColor ? { color: st.labelColor } : undefined}>{caption}</label>
            </>
          );
        } else if (x.kind === "phone") {
          control = <PhoneField id={id} name={x.id} label={caption} required={x.required} country={shopCountry} inputClassName={BOX} labelClassName={TOP} inputStyle={fieldStyle} labelStyle={lblStyle} />;
        } else {
          const type = x.kind === "email" ? "email" : "text";
          const auto = { first_name: "given-name", last_name: "family-name", email: "email", company: "organization", job_title: "organization-title" }[x.kind as string];
          control = (
            <>
              <input {...common} className={BOX} type={type} maxLength={x.kind === "email" ? 254 : 120} {...(auto ? { autoComplete: auto } : null)} />
              <label htmlFor={id} className={FLOAT} style={lblStyle}>{caption}</label>
            </>
          );
        }
        return (
          <div key={x.id} className={`${span} relative`}>
            {control}
            {x.kind === "email" ? (
              <p id={errId} className="bs-field-error">
                <span aria-hidden="true">⚠ </span>Enter an email address, like name@example.com.
              </p>
            ) : null}
          </div>
        );
      })}
      {/* Honeypot: hidden from people, filled by bots. */}
      <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {state === "error" ? (
        <p role="alert" className="col-span-2 text-sm text-red-600">{error}</p>
      ) : null}
      <button
        type="submit"
        disabled={state === "sending"}
        className={`bsb-btn bsb-btn-primary col-span-2 disabled:opacity-60 ${align}`}
        style={{ padding: BTN[st.buttonSize], ...(st.accent ? { background: st.accent, borderColor: st.accent } : null), borderRadius: RADIUS[st.radius === "square" ? "square" : "sm"] }}
      >
        {state === "sending" ? "Sending..." : form.submitLabel}
      </button>
      {form.consentText ? <p className="col-span-2 text-xs opacity-70">{form.consentText}</p> : null}
    </form>
  );
}

/** A saved form inline, or behind a button that opens it in a native dialog (focus, Escape and the backdrop come from the browser). */
export function SavedFormClient({ options }: { options: FormRenderOptions }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const st = options.form.style;
  const boxStyle: CSSProperties = {
    ...(st.containerBg ? { background: st.containerBg } : null),
    padding: PAD[st.padding],
    borderRadius: RADIUS[st.radius],
    ...(st.outerBorder ? { border: "1px solid color-mix(in srgb, currentColor 20%, transparent)" } : null),
  };
  if (options.display !== "popup") return <div style={boxStyle}><FormBody options={options} /></div>;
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
