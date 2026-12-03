import { Search, X } from "lucide-react";
import { Input } from "@bs/ui";

/** A list's search box with a clear button. */
export function SearchBox({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) {
  return (
    <div className="relative w-full max-w-sm">
      <Search aria-hidden="true" className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} maxLength={100} className="h-9 px-9 text-sm" />
      {value ? (
        <button type="button" aria-label="Clear search" onClick={() => onChange("")} className="absolute right-1 top-1 rounded-md p-1.5 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
          <X aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
