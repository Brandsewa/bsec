import { useState, type FormEvent, type MouseEvent } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import { Alert, Button, ConfirmDialog, EmptyState, Field, Input, PageContainer, PageHeader, PageSkeleton, SectionCard, toast } from "@bs/ui";
import type { LookbookDetail, LookbookLook, LookbookRailItem } from "@bs/contracts";
import { ProductPickerDialog, type PickedProduct } from "../../../components/product/product-picker-dialog.tsx";
import { useUnsavedGuard } from "../../../components/settings/settings-page.tsx";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/apps/lookbook_/$id")({
  pendingComponent: () => <PageSkeleton />,
  component: LookbookEditorPage,
});

function LookbookEditorPage() {
  const { id } = Route.useParams();
  const query = useQuery({ ...orpc.admin.lookbooks.get.queryOptions({ input: { id } }), refetchOnWindowFocus: false, gcTime: 0 });
  if (query.isLoading) return <PageSkeleton />;
  if (!query.data) return <PageContainer><EmptyState title="Could not load this lookbook" description={errorMessage(query.error)} action={<Button onClick={() => void query.refetch()}>Try again</Button>} /></PageContainer>;
  return <Editor key={query.data.id} initial={query.data} />;
}

type Pictures = Record<string, string>;
type Titles = Map<string, { title: string; listed: boolean }>;

const moved = <T,>(list: T[], from: number, by: -1 | 1): T[] => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(from + by, 0, item);
  return next;
};

function Editor({ initial }: { initial: LookbookDetail }) {
  const navigate = useNavigate();
  const [name, setName] = useState(initial.name);
  const [looks, setLooks] = useState<LookbookLook[]>(initial.looks);
  const [rail, setRail] = useState<LookbookRailItem[]>(initial.rail);
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify({ name: initial.name, looks: initial.looks, rail: initial.rail }));
  const dirty = JSON.stringify({ name, looks, rail }) !== savedSnapshot;
  const guard = useUnsavedGuard(dirty);
  const [media, setMedia] = useState<Pictures>(initial.media);
  const [titles, setTitles] = useState<Titles>(() => new Map(initial.products.map((p) => [p.id, p])));
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  /** Which picture slot the media library is filling. */
  const [picking, setPicking] = useState<((mediaId: string) => void) | null>(null);
  const [productsFor, setProductsFor] = useState<{ selected: PickedProduct[]; done(list: PickedProduct[]): void } | null>(null);

  const chooseProducts = (ids: string[], done: (ids: string[]) => void) =>
    setProductsFor({
      selected: ids.map((id) => ({ id, title: titles.get(id)?.title ?? "Removed product" })),
      done: (list) => {
        setTitles((t) => new Map([...t, ...list.map((p) => [p.id, { title: p.title, listed: p.status === undefined || p.status === "active" }] as const)]));
        done(list.map((p) => p.id));
      },
    });
  const pickPicture = (apply: (mediaId: string) => void) => setPicking(() => apply);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (rail.some((r) => !r.frontMediaId)) return void toast.error("Choose a front picture for every garment");
    setBusy(true);
    try {
      const saved = await client.admin.lookbooks.update({ id: initial.id, name: name.trim(), looks, rail });
      setMedia((m) => ({ ...m, ...saved.media }));
      setSavedSnapshot(JSON.stringify({ name, looks, rail }));
      toast.success("Saved");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await client.admin.lookbooks.remove({ id: initial.id });
      await navigate({ to: "/apps/lookbook" });
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  const looksKind = initial.kind === "looks";
  const productName = (id: string) => {
    const found = titles.get(id);
    if (!found) return "Removed product";
    return found.listed ? found.title : `${found.title} (not visible to shoppers)`;
  };

  return (
    <PageContainer size="full">
      {guard}
      <form onSubmit={(e) => void save(e)} className="grid grid-cols-[minmax(0,1fr)] gap-5" aria-label="Lookbook">
        <PageHeader
          title={initial.name}
          description={looksKind ? "Each look is a picture with the products worn in it." : "Each garment needs a front picture. A side picture makes the turn look better; a back picture adds a front and back switch."}
          aside={
            <span className="flex gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setRemoving(true)}>Delete</Button>
              <Button type="submit" size="sm" disabled={busy}>Save</Button>
            </span>
          }
        />
        <Link to="/apps/lookbook" className="text-sm underline">Back to lookbooks</Link>
        <div className="max-w-sm">
          <Field id="lb-title" label="Name">
            <Input id="lb-title" name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </Field>
        </div>
        {looksKind
          ? looks.map((look, i) => (
              <LookCard
                key={look.id}
                index={i}
                count={looks.length}
                look={look}
                url={media[look.imageMediaId]}
                productName={productName}
                onChange={(next) => setLooks((all) => all.map((l) => (l.id === look.id ? next : l)))}
                onMove={(by) => setLooks((all) => moved(all, i, by))}
                onRemove={() => setLooks((all) => all.filter((l) => l.id !== look.id))}
                onPicture={() => pickPicture((imageMediaId) => setLooks((all) => all.map((l) => (l.id === look.id ? { ...l, imageMediaId } : l))))}
                onProducts={() =>
                  chooseProducts(look.products.map((p) => p.productId), (ids) =>
                    setLooks((all) => all.map((l) => (l.id === look.id ? { ...l, products: ids.slice(0, 8).map((productId) => l.products.find((p) => p.productId === productId) ?? { productId }) } : l))),
                  )
                }
              />
            ))
          : rail.map((item, i) => (
              <SectionCard key={item.id} title={`${i + 1}. ${productName(item.productId)}`}>
                <div className="flex flex-wrap items-end gap-4">
                  {(
                    [
                      ["frontMediaId", "Front"],
                      ["sideMediaId", "Side"],
                      ["backMediaId", "Back"],
                    ] as const
                  ).map(([field, label]) => {
                    const mediaId = item[field];
                    const apply = (value: string | undefined) => setRail((all) => all.map((r) => (r.id === item.id ? { ...r, [field]: value } : r)));
                    return (
                      <div key={field} className="grid justify-items-center gap-1.5">
                        {mediaId && media[mediaId] ? <img src={media[mediaId]} alt={`${label} picture`} className="h-28 w-20 rounded-md border border-border-soft object-contain" /> : <span className="grid h-28 w-20 place-items-center rounded-md bg-muted text-xs text-muted-foreground">No picture</span>}
                        <Button type="button" size="sm" variant="outline" onClick={() => pickPicture((v) => apply(v))}>{label}</Button>
                        {mediaId && field !== "frontMediaId" ? <Button type="button" size="sm" variant="ghost" onClick={() => apply(undefined)}>Remove {label.toLowerCase()}</Button> : null}
                      </div>
                    );
                  })}
                  <div className="ml-auto flex gap-1.5">
                    <Button type="button" size="sm" variant="ghost" disabled={i === 0} onClick={() => setRail((all) => moved(all, i, -1))}>Move up</Button>
                    <Button type="button" size="sm" variant="ghost" disabled={i === rail.length - 1} onClick={() => setRail((all) => moved(all, i, 1))}>Move down</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setRail((all) => all.filter((r) => r.id !== item.id))}>Remove</Button>
                  </div>
                </div>
              </SectionCard>
            ))}
        <div className="flex flex-wrap items-center gap-2">
          {looksKind ? (
            <Button type="button" size="sm" variant="outline" disabled={looks.length >= 30} onClick={() => pickPicture((imageMediaId) => setLooks((all) => [...all, { id: crypto.randomUUID(), title: "", imageMediaId, products: [] }]))}>
              Add a look
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={rail.length >= 30}
              onClick={() =>
                // Every ticked product joins the rail; each then needs its front picture before saving.
                chooseProducts([], (ids) => setRail((all) => [...all, ...ids.slice(0, 30 - all.length).map((productId) => ({ id: crypto.randomUUID(), productId, frontMediaId: "" }))]))
              }
            >
              Add garments
            </Button>
          )}
          <Button type="submit" size="sm" variant="outline" disabled={busy}>Save</Button>
        </div>
        {!looksKind && rail.length === 0 ? <Alert>Add garments by choosing their products, then give each a front picture. Pictures with the background removed look best.</Alert> : null}
      </form>

      <MediaPickerDialog
        open={!!picking}
        onOpenChange={(open) => !open && setPicking(null)}
        accept={["image"]}
        onSelect={(items) => {
          const item = items[0];
          if (item && picking) {
            const { url } = item;
            if (url) setMedia((m) => ({ ...m, [item.id]: url }));
            picking(item.id);
          }
          setPicking(null);
        }}
      />
      <ProductPickerDialog
        open={!!productsFor}
        onOpenChange={(open) => !open && setProductsFor(null)}
        selected={productsFor?.selected ?? []}
        onSave={(list) => productsFor?.done(list)}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Delete ${initial.name}?`}
        description="Pages that show it will show nothing in its place. Your products and pictures stay."
        confirmLabel="Delete"
        destructive
        pending={busy}
        onConfirm={() => void remove()}
      />
    </PageContainer>
  );
}

function LookCard({
  index,
  count,
  look,
  url,
  productName,
  onChange,
  onMove,
  onRemove,
  onPicture,
  onProducts,
}: {
  index: number;
  count: number;
  look: LookbookLook;
  url: string | undefined;
  productName(id: string): string;
  onChange(next: LookbookLook): void;
  onMove(by: -1 | 1): void;
  onRemove(): void;
  onPicture(): void;
  onProducts(): void;
}) {
  /** The product whose dot the next click on the picture places. */
  const [placing, setPlacing] = useState<string | null>(null);
  const setPoint = (productId: string, point: { x?: number | undefined; y?: number | undefined }) =>
    onChange({ ...look, products: look.products.map((p) => (p.productId === productId ? { ...p, ...point } : p)) });

  function place(e: MouseEvent<HTMLButtonElement>) {
    // A keyboard press has no position; the across and down fields do that job.
    if (!placing || e.detail === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const percent = (v: number) => Math.round(Math.min(100, Math.max(0, v)));
    setPoint(placing, { x: percent(((e.clientX - box.left) / box.width) * 100), y: percent(((e.clientY - box.top) / box.height) * 100) });
    setPlacing(null);
  }

  return (
    <SectionCard title={`Look ${index + 1}`}>
      <div className="flex flex-wrap items-start gap-5">
        <div className="grid justify-items-start gap-2">
          <button type="button" className={`relative block w-52 overflow-hidden rounded-md border border-border ${placing ? "cursor-crosshair" : "cursor-default"}`} aria-label={placing ? `Place the dot for ${productName(placing)}` : "Picture of this look"} onClick={place}>
            {url ? <img src={url} alt="" className="block w-full" /> : <span className="grid h-64 place-items-center bg-muted text-xs text-muted-foreground">No picture</span>}
            {look.products.map((p, i) =>
              p.x === undefined || p.y === undefined ? null : (
                <span key={p.productId} className="absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-border bg-background text-[11px] font-semibold text-foreground" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
                  {i + 1}
                </span>
              ),
            )}
          </button>
          <Button type="button" size="sm" variant="outline" onClick={onPicture}>Change picture</Button>
        </div>
        <div className="grid min-w-64 flex-1 gap-3">
          <Field id={`look-${look.id}`} label="Title">
            <Input id={`look-${look.id}`} name="title" value={look.title} maxLength={100} onChange={(e) => onChange({ ...look, title: e.target.value })} />
          </Field>
          {look.products.length === 0 ? (
            <p role="status" className="text-xs text-warning">Shoppers will see this picture without products.</p>
          ) : null}
          <ul className="grid gap-2">
            {look.products.map((p, i) => (
              <li key={p.productId} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-40 flex-1">{i + 1}. {productName(p.productId)}</span>
                <Button type="button" size="sm" variant={placing === p.productId ? "secondary" : "ghost"} aria-pressed={placing === p.productId} onClick={() => setPlacing(placing === p.productId ? null : p.productId)}>
                  {placing === p.productId ? "Now click the picture" : "Place dot"}
                </Button>
                {(["x", "y"] as const).map((axis) => (
                  <AxisInput
                    key={axis}
                    axis={axis}
                    value={p[axis]}
                    label={`${productName(p.productId)}: dot ${axis === "x" ? "across" : "down"} (percent)`}
                    onCommit={(val) => {
                      if (val === undefined) setPoint(p.productId, { [axis]: undefined });
                      else setPoint(p.productId, { [axis]: val });
                    }}
                  />
                ))}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={onProducts}>Products in this look</Button>
            <Button type="button" size="sm" variant="ghost" disabled={index === 0} onClick={() => onMove(-1)}>Move up</Button>
            <Button type="button" size="sm" variant="ghost" disabled={index === count - 1} onClick={() => onMove(1)}>Move down</Button>
            <Button type="button" size="sm" variant="ghost" onClick={onRemove}>Remove look</Button>
          </div>
        </div>
      </div>
    </SectionCard>
  );
}

/** Holds typed hotspot coordinate locally and commits on blur without forcing 50 into the other axis (9-F2). */
function AxisInput({
  axis,
  value,
  label,
  onCommit,
}: {
  axis: "x" | "y";
  value: number | undefined;
  label: string;
  onCommit(next: number | undefined): void;
}) {
  const [draft, setDraft] = useState(value === undefined ? "" : String(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value === undefined ? "" : String(value));
  }
  return (
    <Input
      type="number"
      min={0}
      max={100}
      className="w-20"
      aria-label={label}
      placeholder={axis === "x" ? "Across" : "Down"}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const trimmed = draft.trim();
        if (trimmed === "") {
          onCommit(undefined);
          return;
        }
        const n = Number(trimmed);
        if (!Number.isFinite(n)) {
          setDraft(value === undefined ? "" : String(value));
          return;
        }
        const clamped = Math.min(100, Math.max(0, Math.round(n)));
        setDraft(String(clamped));
        onCommit(clamped);
      }}
    />
  );
}
