import { useState } from "react";
import type { CustomField } from "@puckeditor/core";

type Device = "desktop" | "tablet" | "mobile";
type Sizes = Record<string, Partial<Record<Device, number>> | undefined>;

const DEVICES: Array<[Device, string]> = [
  ["desktop", "Desktop"],
  ["tablet", "Tablet"],
  ["mobile", "Phone"],
];

/** Saved when the box is left: a half-typed number would be below the smallest size and blank the block mid-edit. */
function SizeInput({ value, label, onCommit }: { value: number | undefined; label: string; onCommit: (v: number | undefined) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Math.round(Number(draft));
    onCommit(draft.trim() === "" || !Number.isFinite(n) ? undefined : Math.min(120, Math.max(8, n)));
    setDraft(null);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      min={8}
      max={120}
      aria-label={label}
      placeholder="Auto"
      value={draft ?? value ?? ""}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && commit()}
      style={{ width: "100%", minWidth: 0, boxSizing: "border-box", padding: "4px 6px", fontSize: 12, border: "1px solid #e4e4e7", borderRadius: 6 }}
    />
  );
}

/** Text size in px per element and screen; an empty box keeps the theme's size, or follows the larger screen. */
export const textSizesField = (label: string, parts: Record<string, string>): CustomField<Sizes | undefined> => ({
  type: "custom",
  label,
  render: ({ value, onChange }) => (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend style={{ fontSize: 12, fontWeight: 600, padding: 0, marginBottom: 6 }}>{label}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) repeat(3, minmax(0, 1fr))", gap: 6, alignItems: "center", fontSize: 11 }}>
        <span />
        {DEVICES.map(([, name]) => (
          <span key={name} style={{ color: "#71717a" }}>
            {name}
          </span>
        ))}
        {Object.entries(parts).map(([part, name]) => (
          <div key={part} style={{ display: "contents" }}>
            <span style={{ fontWeight: 500 }}>{name}</span>
            {DEVICES.map(([device, deviceName]) => (
              <SizeInput
                key={device}
                label={`${name}, ${deviceName} size in px`}
                value={value?.[part]?.[device]}
                onCommit={(px) => {
                  const next = Object.fromEntries(Object.entries({ ...value?.[part], [device]: px }).filter(([, v]) => v !== undefined));
                  onChange({ ...value, [part]: next });
                }}
              />
            ))}
          </div>
        ))}
      </div>
    </fieldset>
  ),
});
