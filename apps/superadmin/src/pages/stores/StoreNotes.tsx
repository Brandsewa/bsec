import { useState, type FormEvent } from "react";
import { Pencil, Pin, PinOff } from "lucide-react";
import { Button, Label, StatusBadge, Textarea, toast } from "@bs/ui";
import type { PlatformTenantDetail } from "@bs/contracts";
import { client } from "../../lib/orpc.ts";
import { messageOf } from "../../lib/errors.ts";
import { fmtDateTime } from "../../lib/format.ts";

type Note = PlatformTenantDetail["notes"][number];

/** Staff notes about a store. The owner never sees them; pinned ones also show on the store's overview. */
export function StoreNotes({ storeId, notes, onChanged }: { storeId: string; notes: Note[]; onChanged: () => void }) {
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      onChanged();
      return true;
    } catch (err) {
      toast.error(messageOf(err, "Could not save the note"));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (await run(() => client.tenants.addNote({ id: storeId, body: draft.trim() }), "Note added")) setDraft("");
  }

  return (
    <div className="grid max-w-3xl grid-cols-1 gap-4">
      <form onSubmit={(e) => void add(e)} className="grid gap-2 rounded-(--radius-card) border border-border-soft bg-card p-4">
        <Label htmlFor="new-note">Add a note (only staff see notes)</Label>
        <Textarea id="new-note" rows={3} maxLength={5000} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <div>
          <Button size="sm" type="submit" disabled={busy || !draft.trim()}>
            Add note
          </Button>
        </div>
      </form>
      {notes.length === 0 ? <p className="text-sm text-muted-foreground">No notes yet.</p> : null}
      <ul className="grid gap-3">
        {notes.map((n) => (
          <li key={n.id} className="grid gap-2 rounded-(--radius-card) border border-border-soft bg-card p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{n.authorName || n.authorEmail || "Staff"}</span>
                {fmtDateTime(n.createdAt)}
                {n.edited ? "· edited" : null}
                {n.pinned ? <StatusBadge tone="info" label="Pinned" /> : null}
              </span>
              <span className="flex gap-1">
                <Button size="icon-sm" variant="ghost" disabled={busy} aria-label={n.pinned ? "Unpin note" : "Pin note"} onClick={() => void run(() => client.tenants.updateNote({ id: storeId, noteId: n.id, pinned: !n.pinned }), n.pinned ? "Note unpinned" : "Note pinned")}>
                  {n.pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
                </Button>
                <Button size="icon-sm" variant="ghost" disabled={busy} aria-label="Edit note" onClick={() => setEditing({ id: n.id, body: n.body })}>
                  <Pencil aria-hidden />
                </Button>
              </span>
            </div>
            {editing?.id === n.id ? (
              <div className="grid gap-2">
                <Textarea aria-label="Note" rows={4} maxLength={5000} value={editing.body} onChange={(e) => setEditing({ id: n.id, body: e.target.value })} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy || !editing.body.trim()} onClick={() => void run(() => client.tenants.updateNote({ id: storeId, noteId: n.id, body: editing.body.trim() }), "Note saved").then((ok) => ok && setEditing(null))}>
                    Save
                  </Button>
                  <Button size="sm" variant="outline" className="bg-card" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <p className="break-words whitespace-pre-wrap text-foreground">{n.body}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
