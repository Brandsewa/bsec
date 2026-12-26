import { useEffect, useState } from "react";
import type { CustomField } from "@puckeditor/core";
import { useHost } from "./context.tsx";

const box = { border: "1px solid #ddd", borderRadius: 6, padding: "6px 8px", fontSize: 13, width: "100%" } as const;

/** Picks one of the store's lookbooks (Apps > Lookbook) of the kind the block shows. Stores its handle. */
function LookbookSelect({ value, onChange, name, label, kind }: { value: string | undefined; onChange: (v: string) => void; name: string; label: string; kind: "looks" | "rail" }) {
  const host = useHost();
  const [options, setOptions] = useState<Array<{ handle: string; title: string }>>([]);
  useEffect(() => {
    let mounted = true;
    host?.listLookbooks?.()
      .then((list) => {
        if (mounted && list) setOptions(list.filter((l) => l.kind === kind));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [host, kind]);
  const current = value ?? "";
  return (
    <div>
      <label htmlFor={name} style={{ fontSize: 12, fontWeight: 600, display: "block", marginBottom: 6 }}>
        {label}
      </label>
      <select id={name} value={current} onChange={(e) => onChange(e.target.value)} style={box}>
        <option value="">Choose...</option>
        {options.map((o) => (
          <option key={o.handle} value={o.handle}>
            {o.title}
          </option>
        ))}
        {current && !options.some((o) => o.handle === current) ? <option value={current}>{current} (not found)</option> : null}
      </select>
      <span style={{ fontSize: 11, color: "#666", display: "block", marginTop: 4 }}>Create and edit these under Apps &gt; Lookbook.</span>
    </div>
  );
}

export function lookbookField(label: string, kind: "looks" | "rail"): CustomField<string | undefined> {
  return {
    type: "custom",
    label,
    render: ({ value, onChange, name }) => <LookbookSelect value={value} onChange={onChange} name={name} label={label} kind={kind} />,
  };
}
