import { useEffect, useState } from "react";
import type { CustomField } from "@puckeditor/core";
import { useHost } from "./context.tsx";

const box = { border: "1px solid #ddd", borderRadius: 6, padding: "6px 8px", fontSize: 13, width: "100%" } as const;

/** Picks one of the store's saved forms (Admin > Forms). Stores the form's handle; empty = none picked yet. */
function FormSelect({ value, onChange, name, label }: { value: string | undefined; onChange: (v: string | undefined) => void; name: string; label: string }) {
  const host = useHost();
  const [forms, setForms] = useState<Array<{ handle: string; title: string }>>([]);
  useEffect(() => {
    let mounted = true;
    host?.listForms?.()
      .then((list) => {
        if (mounted && Array.isArray(list)) setForms(list);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [host]);
  const current = value ?? "";
  return (
    <div>
      <label htmlFor={name} style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>
        {label}
      </label>
      <select id={name} value={current} onChange={(e) => onChange(e.target.value || undefined)} style={box}>
        <option value="">Choose a form...</option>
        {forms.map((f) => (
          <option key={f.handle} value={f.handle}>
            {f.title}
          </option>
        ))}
        {current && !forms.some((f) => f.handle === current) ? <option value={current}>{current} (not found)</option> : null}
      </select>
      <span style={{ fontSize: 11, color: "#666", display: "block", marginTop: 4 }}>Create and edit forms under Forms in the admin menu.</span>
    </div>
  );
}

export function formField(label: string): CustomField<string | undefined> {
  return {
    type: "custom",
    label,
    render: ({ value, onChange, name }) => <FormSelect value={value} onChange={onChange} name={name} label={label} />,
  };
}
