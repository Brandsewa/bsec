import { useState, type FormEvent } from "react";
import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Field, Input, PageContainer, PageHeader, PageSkeleton, SectionCard, SimpleSelect, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSection, toast } from "@bs/ui";
import { client, orpc } from "../../../lib/orpc.ts";
import { errorMessage } from "../../../lib/errors.ts";

export const Route = createFileRoute("/_store/apps/lookbook")({
  pendingComponent: () => <PageSkeleton />,
  component: LookbookPage,
});

const KIND = { looks: "Lookbook (outfits & pins)", rail: "Slider (hanging rail — front & back)" } as const;

function LookbookPage() {
  const list = useQuery(orpc.admin.lookbooks.list.queryOptions());
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"looks" | "rail">("looks");
  const [busy, setBusy] = useState(false);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      const made = await client.admin.lookbooks.create({ name: name.trim(), kind });
      await navigate({ to: "/apps/lookbook/$id", params: { id: made.id } });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (list.isLoading) return <PageSkeleton />;
  const data = list.data;
  return (
    <PageContainer size="full">
      <PageHeader title="Lookbook" description="Create styled outfit lookbooks or front-and-back garment sliders. Place them on a page with the theme editor." />
      {!data?.active ? (
        <Alert role="alert">
          {list.isError ? errorMessage(list.error) : "Lookbook is not switched on for this store."} <Link to="/apps" className="font-medium underline">Open the Apps page</Link>.
        </Alert>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <SectionCard title="New lookbook or slider">
            <form onSubmit={(e) => void create(e)} className="flex flex-wrap items-end gap-3" aria-label="New lookbook or slider">
              <div className="min-w-56">
                <Field id="lb-name" label="Name">
                  <Input id="lb-name" name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
                </Field>
              </div>
              <div className="w-72">
                <Field id="lb-kind" label="Type">
                  <SimpleSelect id="lb-kind" value={kind} onChange={(v) => setKind(v as "looks" | "rail")} options={[{ value: "looks", label: KIND.looks }, { value: "rail", label: KIND.rail }]} />
                </Field>
              </div>
              <Button type="submit" size="sm" disabled={busy}>Create</Button>
            </form>
          </SectionCard>
          <TableSection title="Lookbooks">
            {data.lookbooks.length === 0 ? (
              <p className="p-4 text-sm text-muted-foreground">None yet. Create one above, then add it to a page in the theme editor.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">Items</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.lookbooks.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell><Link to="/apps/lookbook/$id" params={{ id: l.id }} className="font-medium underline">{l.name}</Link></TableCell>
                      <TableCell>{KIND[l.kind]}</TableCell>
                      <TableCell className="text-right">{l.itemCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </TableSection>
        </div>
      )}
    </PageContainer>
  );
}
