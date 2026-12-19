import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Field, FieldDescription, FieldGroup, FieldLabel, Input, PageContainer, PageHeader, PageSkeleton, Switch, Textarea, toast } from "@bs/ui";
import type { SavedFormConfig } from "@bs/contracts";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import { errorMessage } from "../../lib/errors.ts";
import { orpc } from "../../lib/orpc.ts";
import type { client } from "../../lib/orpc.ts";
import { useAccess } from "../../lib/use-can.ts";
import { KIND_LABEL } from "./forms.tsx";

type Detail = Awaited<ReturnType<typeof client.admin.savedForms.get>>;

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

/** One switch row: label, hint, and the switch on the right. */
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

function FormEditor({ form }: { form: Detail }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const canWrite = useAccess().can("content.write");
  const [name, setName] = useState(form.name);
  const [handle, setHandle] = useState(form.handle);
  const [active, setActive] = useState(form.status === "active");
  const [cfg, setCfg] = useState<SavedFormConfig>(form.config);
  const [options, setOptions] = useState(form.config.fields.dropdown.options.join(", "));
  const [pickerOpen, setPickerOpen] = useState(false);
  const f = cfg.fields;
  const patchFields = (p: Partial<SavedFormConfig["fields"]>) => setCfg({ ...cfg, fields: { ...f, ...p } });

  const optionList = options.split(",").map((o) => o.trim()).filter(Boolean);
  const save = useMutation(
    orpc.admin.savedForms.update.mutationOptions({
      onSuccess: () => {
        toast.success("Form saved. Pages that show it update within a minute.");
        void queryClient.invalidateQueries({ queryKey: orpc.admin.savedForms.key() });
      },
      onError: (e) => toast.error(errorMessage(e)),
    }),
  );

  const ready = name.trim() !== "" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) && (!f.dropdown.show || optionList.length > 0);
  const submit = () => {
    if (!ready || !canWrite) return;
    save.mutate({
      id: form.id,
      name: name.trim(),
      handle,
      status: active ? "active" : "off",
      config: { ...cfg, fields: { ...f, dropdown: { ...f.dropdown, options: optionList } } },
    });
  };

  return (
    <PageContainer>
      <PageHeader
        back={{ href: "/forms", label: "Forms" }}
        title={form.name}
        description={`${KIND_LABEL[form.kind]}. To show it, add a Form block to a page in the theme builder and choose "${form.name}".`}
        aside={
          canWrite ? (
            <Button size="sm" disabled={!ready || save.isPending} onClick={submit}>
              {save.isPending ? "Saving..." : "Save"}
            </Button>
          ) : null
        }
      />
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <fieldset disabled={!canWrite} className="grid min-w-0 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Form</CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="form-name">Name</FieldLabel>
                  <Input id="form-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                  <FieldDescription>Only you see this. It labels submissions in your inbox.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="form-handle">Handle</FieldLabel>
                  <Input id="form-handle" value={handle} maxLength={60} onChange={(e) => setHandle(e.target.value.toLowerCase())} />
                  <FieldDescription>Lowercase letters, numbers and dashes. Pages find the form by this. Changing it after pages use the form disconnects them.</FieldDescription>
                </Field>
                <Toggle id="form-active" label="Show this form on the store" hint="Off hides it everywhere without removing it from pages." checked={active} onChange={setActive} />
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Fields</CardTitle>
              <CardDescription>The email field is always there. Add the others you need.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="f-email">Email label</FieldLabel>
                  <Input id="f-email" value={f.emailLabel} maxLength={60} onChange={(e) => patchFields({ emailLabel: e.target.value })} />
                </Field>

                <Toggle id="f-name" label="Name field" checked={f.name.show} onChange={(v) => patchFields({ name: { ...f.name, show: v } })} />
                {f.name.show ? (
                  <div className="grid gap-3 pl-4">
                    <Input aria-label="Name label" value={f.name.label} maxLength={60} onChange={(e) => patchFields({ name: { ...f.name, label: e.target.value } })} />
                    <Toggle id="f-name-req" label="Required" checked={f.name.required} onChange={(v) => patchFields({ name: { ...f.name, required: v } })} />
                  </div>
                ) : null}

                <Toggle id="f-phone" label="Phone number field" checked={f.phone.show} onChange={(v) => patchFields({ phone: { ...f.phone, show: v } })} />
                {f.phone.show ? (
                  <div className="grid gap-3 pl-4">
                    <Input aria-label="Phone label" value={f.phone.label} maxLength={60} onChange={(e) => patchFields({ phone: { ...f.phone, label: e.target.value } })} />
                    <Toggle id="f-phone-req" label="Required" checked={f.phone.required} onChange={(v) => patchFields({ phone: { ...f.phone, required: v } })} />
                  </div>
                ) : null}

                <Toggle id="f-dd" label="Dropdown list" hint="For example a topic or business type." checked={f.dropdown.show} onChange={(v) => patchFields({ dropdown: { ...f.dropdown, show: v } })} />
                {f.dropdown.show ? (
                  <div className="grid gap-3 pl-4">
                    <Input aria-label="Dropdown label" value={f.dropdown.label} maxLength={60} onChange={(e) => patchFields({ dropdown: { ...f.dropdown, label: e.target.value } })} />
                    <Field>
                      <FieldLabel htmlFor="f-dd-options">Choices</FieldLabel>
                      <Input id="f-dd-options" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="General question, Order support, Wholesale" />
                      <FieldDescription>Separate choices with commas.</FieldDescription>
                    </Field>
                    <Toggle id="f-dd-multi" label="Visitors can pick several" checked={f.dropdown.multiple} onChange={(v) => patchFields({ dropdown: { ...f.dropdown, multiple: v } })} />
                  </div>
                ) : null}

                <Toggle id="f-msg" label="Message box" checked={f.message.show} onChange={(v) => patchFields({ message: { ...f.message, show: v } })} />
                {f.message.show ? (
                  <div className="grid gap-3 pl-4">
                    <Input aria-label="Message label" value={f.message.label} maxLength={60} onChange={(e) => patchFields({ message: { ...f.message, label: e.target.value } })} />
                    <Toggle id="f-msg-req" label="Required" checked={f.message.required} onChange={(v) => patchFields({ message: { ...f.message, required: v } })} />
                  </div>
                ) : null}
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Button and messages</CardTitle>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="f-submit">Button text</FieldLabel>
                  <Input id="f-submit" value={cfg.submitLabel} maxLength={40} onChange={(e) => setCfg({ ...cfg, submitLabel: e.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="f-success">Thank-you message</FieldLabel>
                  <Textarea id="f-success" value={cfg.successMessage} maxLength={200} rows={2} onChange={(e) => setCfg({ ...cfg, successMessage: e.target.value })} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="f-consent">Small print under the button</FieldLabel>
                  <Input id="f-consent" value={cfg.consentText} maxLength={200} onChange={(e) => setCfg({ ...cfg, consentText: e.target.value })} />
                  <FieldDescription>For example what visitors agree to when they subscribe.</FieldDescription>
                </Field>
              </FieldGroup>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>After someone sends it</CardTitle>
              <CardDescription>Every submission lands in Form submissions and alerts you and your admins.</CardDescription>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="f-recipient">Also email submissions to</FieldLabel>
                  <Input id="f-recipient" type="email" value={cfg.recipientEmail} maxLength={254} onChange={(e) => setCfg({ ...cfg, recipientEmail: e.target.value })} placeholder="sales@yourstore.com" />
                  <FieldDescription>Optional. One more address for this form only. More addresses for every form: Settings, Staff alerts.</FieldDescription>
                </Field>
                <Toggle id="f-subscribe" label="Subscribe them to your newsletter" hint="Adds the email with a consent record. Say so in the small print above." checked={cfg.subscribe} onChange={(v) => setCfg({ ...cfg, subscribe: v })} />
                <Field>
                  <FieldLabel>Free download</FieldLabel>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)}>
                      {cfg.download.mediaId ? "Change file" : "Choose a file"}
                    </Button>
                    {cfg.download.mediaId ? (
                      <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={() => setCfg({ ...cfg, download: { ...cfg.download, mediaId: null } })}>
                        Remove
                      </Button>
                    ) : null}
                    <span className="text-muted-foreground">{cfg.download.mediaId ? "A file is attached." : "No file. Nothing is offered after sending."}</span>
                  </div>
                  <FieldDescription>Shown as a button in the thank-you message, for example a guide or price list. Anyone with the file link can open it, so use it for material you are happy to share.</FieldDescription>
                </Field>
                {cfg.download.mediaId ? (
                  <Field>
                    <FieldLabel htmlFor="f-dl-label">Download button text</FieldLabel>
                    <Input id="f-dl-label" value={cfg.download.buttonLabel} maxLength={60} onChange={(e) => setCfg({ ...cfg, download: { ...cfg.download, buttonLabel: e.target.value } })} />
                  </Field>
                ) : null}
              </FieldGroup>
            </CardContent>
          </Card>
        </fieldset>

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => void navigate({ to: "/forms" })}>Back to forms</Button>
          {canWrite ? <Button type="submit" disabled={!ready || save.isPending}>{save.isPending ? "Saving..." : "Save"}</Button> : null}
        </div>
      </form>

      <MediaPickerDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        accept={["document", "image", "video"]}
        multiple={false}
        onSelect={(selected) => {
          if (selected[0]) setCfg({ ...cfg, download: { ...cfg.download, mediaId: selected[0].id } });
        }}
        title="Choose the download"
      />
    </PageContainer>
  );
}
export default EditFormPage;
