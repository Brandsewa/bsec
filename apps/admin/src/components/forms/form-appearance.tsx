import { useState, type CSSProperties } from "react";
import { Monitor, Smartphone } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, Field, FieldDescription, FieldGroup, FieldLabel, Input, SimpleSelect, Switch } from "@bs/ui";
import { FORM_BORDER_PX, FORM_BUTTON_PAD, FORM_PADDING_PX, FORM_RADIUS_PX, FORM_TEXT_REM } from "@bs/blocks/form-style";
import { FORM_FIELD_DEFAULT_LABEL, type FormElement, type FormStyle, type SavedFormConfig } from "@bs/contracts";

/** Quick accent picks; an empty colour follows the store's theme. */
const SWATCHES = ["#16a34a", "#2563eb", "#4f46e5", "#9333ea", "#db2777", "#f59e0b", "#111827"] as const;
const SIZES = [
  { value: "sm", label: "Small (14px)" },
  { value: "md", label: "Medium (16px)" },
  { value: "lg", label: "Large (18px)" },
];

/** A colour that may be empty ("follow the theme"): a swatch, the hex text, and a reset. */
function ColorField({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const valid = /^#[0-9a-fA-F]{6}$/.test(value);
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label}, colour picker`}
          value={valid ? value : "#ffffff"}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-1"
        />
        <Input id={id} value={value} placeholder="Theme default" maxLength={7} onChange={(e) => onChange(e.target.value.trim())} className="font-mono" />
        {value ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange("")}>
            Reset
          </Button>
        ) : null}
      </div>
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Field orientation="horizontal" className="justify-between">
      <div>
        <FieldLabel htmlFor={id} className="cursor-pointer text-sm font-normal">{label}</FieldLabel>
        {hint ? <p className="text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={(c) => onChange(Boolean(c))} />
    </Field>
  );
}

/** Theme, container, field and type settings for a form. Changes show in the preview beside it at once. */
export function FormStylePanel({ cfg, onChange }: { cfg: SavedFormConfig; onChange: (next: SavedFormConfig) => void }) {
  const st = cfg.style;
  const set = (p: Partial<FormStyle>) => onChange({ ...cfg, style: { ...st, ...p } });
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Theme and colours</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ColorField id="st-accent" label="Accent colour" value={st.accent} onChange={(v) => set({ accent: v })} hint="Colours the button. Empty uses your store's brand colour." />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Accent colour suggestions">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Use ${c}`}
                  aria-pressed={st.accent.toLowerCase() === c}
                  onClick={() => set({ accent: c })}
                  style={{ background: c }}
                  className="size-7 rounded-md border border-border aria-pressed:ring-2 aria-pressed:ring-foreground"
                />
              ))}
            </div>
            <Field>
              <FieldLabel htmlFor="st-button">Button text</FieldLabel>
              <Input id="st-button" value={cfg.submitLabel} maxLength={40} onChange={(e) => onChange({ ...cfg, submitLabel: e.target.value })} />
            </Field>
            <Field>
              <FieldLabel htmlFor="st-small">Small print under the button</FieldLabel>
              <Input id="st-small" value={cfg.consentText} maxLength={200} onChange={(e) => onChange({ ...cfg, consentText: e.target.value })} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Container</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <ColorField id="st-bg" label="Background" value={st.containerBg} onChange={(v) => set({ containerBg: v })} hint="Empty is transparent and blends into the page." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="st-pad">Inner padding</FieldLabel>
                <SimpleSelect id="st-pad" value={st.padding} onChange={(v) => set({ padding: v as FormStyle["padding"] })} options={[{ value: "none", label: "None (0px)" }, { value: "sm", label: "Small (16px)" }, { value: "md", label: "Medium (24px)" }, { value: "lg", label: "Large (40px)" }]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="st-radius">Corner rounding</FieldLabel>
                <SimpleSelect id="st-radius" value={st.radius} onChange={(v) => set({ radius: v as FormStyle["radius"] })} options={[{ value: "square", label: "Square (0px)" }, { value: "sm", label: "Small (6px)" }, { value: "md", label: "Medium (12px)" }, { value: "lg", label: "Large (20px)" }]} />
              </Field>
            </div>
            <Toggle id="st-outer" label="Show an outer border" checked={st.outerBorder} onChange={(v) => set({ outerBorder: v })} />
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Field colours and borders</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <ColorField id="st-fbg" label="Field background" value={st.fieldBg} onChange={(v) => set({ fieldBg: v })} />
              <ColorField id="st-text" label="Input text" value={st.inputText} onChange={(v) => set({ inputText: v })} />
              <ColorField id="st-ph" label="Placeholder" value={st.placeholderColor} onChange={(v) => set({ placeholderColor: v })} />
              <ColorField id="st-label" label="Labels and headings" value={st.labelColor} onChange={(v) => set({ labelColor: v })} />
              <ColorField id="st-check" label="Checkbox accent" value={st.checkboxAccent} onChange={(v) => set({ checkboxAccent: v })} hint="Empty follows the accent colour." />
              <ColorField id="st-border" label="Field border" value={st.fieldBorder} onChange={(v) => set({ fieldBorder: v })} />
            </div>
            <Field>
              <FieldLabel htmlFor="st-bsize">Field border size</FieldLabel>
              <SimpleSelect id="st-bsize" value={st.borderSize} onChange={(v) => set({ borderSize: v as FormStyle["borderSize"] })} options={[{ value: "none", label: "None" }, { value: "thin", label: "Thin (1px)" }, { value: "medium", label: "Medium (2px)" }, { value: "thick", label: "Thick (3px)" }]} />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Text sizes</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="st-in">Input text</FieldLabel>
              <SimpleSelect id="st-in" value={st.inputSize} onChange={(v) => set({ inputSize: v as FormStyle["inputSize"] })} options={SIZES} />
            </Field>
            <Field>
              <FieldLabel htmlFor="st-lb">Labels</FieldLabel>
              <SimpleSelect id="st-lb" value={st.labelSize} onChange={(v) => set({ labelSize: v as FormStyle["labelSize"] })} options={SIZES} />
            </Field>
            <Field>
              <FieldLabel htmlFor="st-bt">Button</FieldLabel>
              <SimpleSelect id="st-bt" value={st.buttonSize} onChange={(v) => set({ buttonSize: v as FormStyle["buttonSize"] })} options={SIZES} />
            </Field>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

const labelOf = (e: Extract<FormElement, { type: "field" }>) => e.label || FORM_FIELD_DEFAULT_LABEL[e.kind];

/**
 * A look-alike of the storefront form, drawn from the same settings and the same size tables. It sits on a white card because
 * visitors see the form on the store's own page, not on the admin's dark screen. Nothing in it can be submitted.
 */
export function FormPreview({ cfg, className }: { cfg: SavedFormConfig; className?: string }) {
  const [mobile, setMobile] = useState(false);
  const st = cfg.style;
  const accent = st.accent || "#111827";
  const box: CSSProperties = {
    background: st.containerBg || undefined,
    padding: FORM_PADDING_PX[st.padding],
    borderRadius: FORM_RADIUS_PX[st.radius],
    border: st.outerBorder ? "1px solid rgba(0,0,0,0.2)" : undefined,
  };
  const field: CSSProperties = {
    background: st.fieldBg || "#ffffff",
    color: st.inputText || "#111827",
    borderColor: st.fieldBorder || "#d1d5db",
    borderWidth: FORM_BORDER_PX[st.borderSize],
    borderStyle: "solid",
    borderRadius: FORM_RADIUS_PX[st.radius === "square" ? "square" : "sm"],
    fontSize: `${FORM_TEXT_REM[st.inputSize]}rem`,
    padding: "0.6rem 0.75rem",
    width: "100%",
  };
  const label: CSSProperties = { color: st.labelColor || "#111827", fontSize: `${FORM_TEXT_REM[st.labelSize]}rem`, fontWeight: 500 };
  return (
    <div className={className}>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">Live preview</h3>
        <div className="flex gap-1" role="group" aria-label="Preview size">
          <Button type="button" size="sm" variant={mobile ? "outline" : "secondary"} aria-pressed={!mobile} onClick={() => setMobile(false)}>
            <Monitor className="mr-1.5 size-3.5" aria-hidden /> Desktop
          </Button>
          <Button type="button" size="sm" variant={mobile ? "secondary" : "outline"} aria-pressed={mobile} onClick={() => setMobile(true)}>
            <Smartphone className="mr-1.5 size-3.5" aria-hidden /> Mobile
          </Button>
        </div>
      </div>
      <div className="rounded-lg border border-border bg-white p-4 text-neutral-900">
        <div className={mobile ? "mx-auto max-w-[375px]" : ""} style={box}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4" style={{ "--pv-ph": st.placeholderColor || "#6b7280" } as CSSProperties}>
            {cfg.elements.map((e) => {
              if (e.type === "heading") return <h3 key={e.id} className="col-span-2 text-lg font-semibold" style={{ color: st.labelColor || undefined }}>{e.text || "Heading"}</h3>;
              if (e.type === "paragraph") return <p key={e.id} className="col-span-2 text-sm opacity-80" style={{ color: st.labelColor || undefined }}>{e.text || "Paragraph text"}</p>;
              const star = e.kind === "email" || e.required ? " *" : "";
              const span = e.width === "half" && !mobile ? "col-span-1" : "col-span-2";
              if (e.kind === "checkbox" || e.kind === "consent") {
                return (
                  <label key={e.id} className={`${span} flex items-start gap-2`} style={label}>
                    <input type="checkbox" disabled className="mt-1 size-4" style={{ accentColor: st.checkboxAccent || st.accent || undefined }} />
                    <span>{labelOf(e)}{star}</span>
                  </label>
                );
              }
              return (
                <div key={e.id} className={`${span} grid gap-1`}>
                  <span style={label}>{labelOf(e)}{star}</span>
                  {e.kind === "long_text" || e.kind === "address" ? (
                    <textarea disabled rows={e.kind === "address" ? 2 : 3} placeholder={e.placeholder} style={field} className="placeholder:[color:var(--pv-ph)]" />
                  ) : e.kind === "dropdown" ? (
                    <div style={{ ...field, color: st.placeholderColor || "#6b7280" }}>{e.placeholder || "Choose..."}</div>
                  ) : (
                    <input disabled placeholder={e.placeholder} style={field} className="placeholder:[color:var(--pv-ph)]" />
                  )}
                </div>
              );
            })}
            <div className="col-span-2">
              <span
                className="inline-block font-semibold text-white"
                style={{ background: accent, padding: FORM_BUTTON_PAD[st.buttonSize], borderRadius: FORM_RADIUS_PX[st.radius === "square" ? "square" : "sm"] }}
              >
                {cfg.submitLabel || "Submit"}
              </span>
            </div>
            {cfg.consentText ? <p className="col-span-2 text-xs opacity-70">{cfg.consentText}</p> : null}
          </div>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">An approximation. Empty colours follow your store theme, so the live form may differ slightly.</p>
    </div>
  );
}
