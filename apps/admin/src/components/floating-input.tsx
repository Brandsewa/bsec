import { useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

// The name sits above the box (Loopo's forms). The component keeps its old name so the sign-in pages need no change.
const FIELD =
  "h-10 w-full rounded-(--radius-field) border border-border bg-card px-3 text-base text-foreground transition-colors hover:border-foreground/30 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:opacity-70 md:text-[13px]";
const LABEL = "text-[13px] font-medium text-foreground";

export function FloatingInput({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  required = false,
  trailing,
  inputMode,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
  required?: boolean;
  trailing?: ReactNode;
  inputMode?: "text" | "numeric";
}) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      <div className="relative">
        <input id={id} type={type} value={value} required={required} autoComplete={autoComplete} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} className={`${FIELD}${trailing ? " pr-11" : ""}`} />
        {trailing}
      </div>
    </div>
  );
}

/** A password field with a show/hide button inside the right edge. */
export function FloatingPassword(props: Omit<Parameters<typeof FloatingInput>[0], "type" | "trailing">) {
  const [shown, setShown] = useState(false);
  return (
    <FloatingInput
      {...props}
      type={shown ? "text" : "password"}
      trailing={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute right-0.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      }
    />
  );
}
