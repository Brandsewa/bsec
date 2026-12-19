import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, CardContent, Field, FieldDescription, FieldLabel, Input, PageContainer, PageHeader, PageSkeleton, ScrollTabs, Switch, toast } from "@bs/ui";
import { SavedFormConfigSchema, type SavedFormConfig } from "@bs/contracts";
import { FieldsTab, NotifyTab, ResponseTab } from "../../components/forms/form-builder.tsx";
import { FormPreview, FormStylePanel } from "../../components/forms/form-appearance.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";
import type { client } from "../../lib/orpc.ts";
import { useAccess } from "../../lib/use-can.ts";
import { KIND_LABEL } from "./forms.tsx";

type Detail = Awaited<ReturnType<typeof client.admin.savedForms.get>>;
type Tab = "fields" | "response" | "style" | "notify";

export const Route = createFileRoute("/_store/forms_/$id")({
  pendingComponent: () => <PageSkeleton />,
  component: EditFormPage,
});

function EditFormPage() {
  const { id } = Route.useParams();
  const query = useQuery(orpc.admin.savedForms.get.queryOptions({ input: { id } }));
  if (query.isLoading) return <PageSkeleton />;
  if (query.isError || !query.data) {
    return (
      <PageContainer>
        <PageHeader back={{ href: "/forms", label: "Forms" }} title="Form not found" />
        <Alert>{query.isError ? errorMessage(query.error) : "This form does not exist."}</Alert>
      </PageContainer>
    );
  }
  return <FormEditor key={query.data.updatedAt} form={query.data} />;
}

function FormEditor({ form }: { form: Detail }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useAccess().can("content.write");
  const [tab, setTab] = useState<Tab>("fields");
  const [name, setName] = useState(form.name);
  const [handle, setHandle] = useState(form.handle);
  const [active, setActive] = useState(form.status === "active");
  const [cfg, setCfgState] = useState<SavedFormConfig>(form.config);
  // A problem is shown only after Save was pressed, on the tab it belongs to; changing the form clears it.
  const [attempt, setAttempt] = useState<{ tab: Tab; message: string } | null>(null);
  const setCfg = (next: SavedFormConfig) => {
    setCfgState(next);
    setAttempt(null);
  };

  const archived = form.status === "archived";
  const initial = useMemo(() => JSON.stringify([form.name, form.handle, form.status === "active", form.config]), [form]);
  const dirty = JSON.stringify([name, handle, active, cfg]) !== initial;

  // The same rules the server applies, checked when Save is pressed.
  const check = SavedFormConfigSchema.safeParse(cfg);
  const issue = check.success ? null : check.error.issues[0];
  const issueTab: Tab = issue?.path[0] === "elements" ? "fields" : issue?.path[0] === "response" ? "response" : "notify";
  const detailsOk = name.trim() !== "" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle);

  const save = useMutation(
    orpc.admin.savedForms.update.mutationOptions({
      onSuccess: () => {
        toast.success("Form saved. Pages that show it update within a minute.");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.savedForms.key() });
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );
  const submit = () => {
    if (!canWrite || !dirty) return;
    if (!detailsOk) {
      toast.error("Give the form a name and a handle with lowercase letters, numbers and dashes.");
      return;
    }
    if (issue) {
      const message = issue.message || "Check the form settings.";
      setAttempt({ tab: issueTab, message });
      setTab(issueTab);
      toast.error(message);
      return;
    }
    save.mutate({ id: form.id, name: name.trim(), handle, ...(archived ? {} : { status: active ? ("active" as const) : ("off" as const) }), config: cfg });
  };

  return (
    <PageContainer size="full">
      <PageHeader
        back={{ href: "/forms", label: "Forms" }}
        title={name || form.name}
        description={`${KIND_LABEL[form.kind]}. To show it, add a Form block to a page in the theme builder and choose "${form.name}".`}
        aside={
          <div className="flex items-center gap-2">
            {dirty ? <span className="text-xs text-muted-foreground">Unsaved changes</span> : null}
            <Button size="sm" variant="outline" onClick={() => void navigate({ to: "/forms" })}>
              {dirty ? "Discard" : "Close"}
            </Button>
            {canWrite ? (
              <Button size="sm" disabled={!dirty || save.isPending} onClick={submit}>
                {save.isPending ? "Saving..." : "Save form"}
              </Button>
            ) : null}
          </div>
        }
      />

      <fieldset disabled={!canWrite} className="grid min-w-0 gap-4">
        {archived ? <Alert>This form is archived: it is hidden on your store and no longer receives submissions. Restore it from the Forms list to use it again.</Alert> : null}
        <Card>
          <CardContent className="grid gap-4 pt-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field>
              <FieldLabel htmlFor="form-name">Name</FieldLabel>
              <Input id="form-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <FieldDescription>Only you see this. It labels submissions in your inbox.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="form-handle">Handle</FieldLabel>
              <Input id="form-handle" value={handle} maxLength={60} onChange={(e) => setHandle(e.target.value.toLowerCase())} className="font-mono" />
              <FieldDescription>Pages find the form by this. Changing it disconnects pages that use it.</FieldDescription>
            </Field>
            <Field orientation="horizontal" className="pb-6">
              <FieldLabel htmlFor="form-active" className="cursor-pointer text-sm font-normal">Show on the store</FieldLabel>
              <Switch id="form-active" checked={active && !archived} disabled={archived} onCheckedChange={(c) => setActive(Boolean(c))} />
            </Field>
          </CardContent>
        </Card>

        <ScrollTabs
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          tabs={[
            { id: "fields", label: "1. Fields and elements" },
            { id: "response", label: "2. Response and redirect" },
            { id: "style", label: "3. Style and live preview" },
            { id: "notify", label: "4. Notifications and newsletter" },
          ]}
        />

        {tab === "fields" ? <FieldsTab cfg={cfg} onChange={setCfg} problem={attempt?.tab === tab ? attempt.message : null} /> : null}
        {tab === "response" ? <ResponseTab cfg={cfg} onChange={setCfg} problem={attempt?.tab === tab ? attempt.message : null} /> : null}
        {tab === "style" ? (
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
            <FormStylePanel cfg={cfg} onChange={setCfg} problem={attempt?.tab === tab ? attempt.message : null} />
            <FormPreview cfg={cfg} className="lg:sticky lg:top-4" />
          </div>
        ) : null}
        {tab === "notify" ? <NotifyTab cfg={cfg} onChange={setCfg} problem={attempt?.tab === tab ? attempt.message : null} /> : null}
      </fieldset>
    </PageContainer>
  );
}
export default EditFormPage;
