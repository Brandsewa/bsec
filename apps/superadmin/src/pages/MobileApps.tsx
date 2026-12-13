import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, PageContainer, PageHeader, PageSkeleton, SimpleSelect, Tabs, TabsContent, TabsList, TabsTrigger, toast } from "@bs/ui";
import { MediaPickerDialog } from "@bs/content-admin/media/media-picker-dialog.tsx";
import type { AppKey, AppSettings, MediaItem } from "@bs/contracts";
import { client } from "../lib/orpc.ts";
import { messageOf } from "../lib/errors.ts";
import { useHasRole } from "../lib/user-context.tsx";

/** The workflow that builds the Android app (apps/mobile). A new build is what carries a changed name or icon to a phone. */
const BUILD_URL = "https://github.com/Brandsewa/bsec/actions/workflows/android.yml";
const HEX = /^#[0-9a-f]{6}$/i;
const VERSION = /^\d{1,3}\.\d{1,3}(\.\d{1,4})?$/;

function ColourField({ id, label, value, disabled, onChange }: { id: string; label: string; value: string; disabled: boolean; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${label} picker`} disabled={disabled} value={HEX.test(value) ? value : ""} onChange={(e) => onChange(e.target.value)} className="size-9 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5" />
        <Input id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className="font-mono" maxLength={7} aria-invalid={!HEX.test(value)} />
      </div>
      {!HEX.test(value) ? <p className="text-xs text-destructive">Use a colour such as #12734a.</p> : null}
    </div>
  );
}

/** How a phone's launcher draws the icon: a 108 unit canvas of which only the middle 72 show, cut to the phone's shape. */
function IconPreview({ settings, shape }: { settings: AppSettings; shape: "rounded-full" | "rounded-[22px]" }) {
  const size = settings.iconStyle === "full" ? "size-[108px]" : "size-[66px]";
  return (
    <figure className="grid w-24 justify-items-center gap-1.5">
      <div className={`flex size-[72px] items-center justify-center overflow-hidden ${shape}`} style={{ backgroundColor: settings.iconBackground }}>
        {settings.iconUrl ? <img src={settings.iconUrl} alt="" className={`${size} max-w-none shrink-0 object-contain`} /> : <span className="text-[10px] text-white">Built in</span>}
      </div>
      <figcaption className="w-full truncate text-center text-xs">{settings.appName || "App"}</figcaption>
    </figure>
  );
}

function ReleaseLog({ settings, disabled, onChange }: { settings: AppSettings; disabled: boolean; onChange: (releases: AppSettings["releases"]) => void }) {
  const [version, setVersion] = useState("");
  const [status, setStatus] = useState<"testing" | "released">("testing");
  const [notes, setNotes] = useState("");
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!VERSION.test(version)) return;
    onChange([{ version, status, notes: notes.trim(), date: new Date().toLocaleDateString("en-CA") }, ...settings.releases]);
    setVersion("");
    setNotes("");
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Releases</CardTitle>
        <CardDescription>Your own record of what went out. Add a line when you hand out a build, then save.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {settings.releases.length === 0 ? <p className="text-sm text-muted-foreground">No releases recorded yet.</p> : null}
        <ul className="grid gap-2">
          {settings.releases.map((r, i) => (
            <li key={`${r.version}-${r.date}-${i}`} className="flex items-start gap-3 rounded-md bg-muted px-3 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.version}</span>
                  <Badge variant="secondary">{r.status === "released" ? "Released" : "Testing"}</Badge>
                  <span className="text-muted-foreground">{r.date}</span>
                </div>
                {r.notes ? <p className="text-muted-foreground">{r.notes}</p> : null}
              </div>
              {!disabled ? (
                <Button type="button" size="sm" variant="ghost" aria-label={`Remove release ${r.version}`} onClick={() => onChange(settings.releases.filter((_, x) => x !== i))}>
                  <Trash2 className="size-3.5" />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {!disabled ? (
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-[8rem_10rem_1fr_auto] sm:items-end">
            <div className="grid gap-1.5">
              <Label htmlFor="release-version">Version</Label>
              <Input id="release-version" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.0.0" maxLength={11} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="release-status">Status</Label>
              <SimpleSelect id="release-status" value={status} onChange={(v) => setStatus(v as "testing" | "released")} options={[{ value: "testing", label: "Testing" }, { value: "released", label: "Released" }]} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="release-notes">What changed</Label>
              <Input id="release-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
            </div>
            <Button type="submit" variant="outline" disabled={!VERSION.test(version)}>
              Add
            </Button>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MobileApps() {
  const canEdit = useHasRole("platform_admin");
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["platform", "mobile-apps"], queryFn: () => client.mobileApps.list() });
  const [tab, setTab] = useState<AppKey>("merchant-android");
  const [drafts, setDrafts] = useState<Partial<Record<AppKey, AppSettings>>>({});
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);

  if (isLoading) return <PageSkeleton />;
  const app = data?.find((a) => a.key === tab);
  if (!data || !app) return <PageContainer><PageHeader title="Mobile apps" description={messageOf(error, "Could not load the app settings.")} /></PageContainer>;

  const current = drafts[tab] ?? app.settings;
  const dirty = JSON.stringify(current) !== JSON.stringify(app.settings);
  const valid = current.appName.trim().length > 0 && current.appName.length <= 30 && VERSION.test(current.versionName) && HEX.test(current.iconBackground) && HEX.test(current.splashBackground);
  const set = (patch: Partial<AppSettings>) => setDrafts((d) => ({ ...d, [tab]: { ...current, ...patch } }));
  const discard = () => setDrafts((d) => ({ ...d, [tab]: undefined }));

  const save = async () => {
    setSaving(true);
    try {
      await client.mobileApps.save({ key: tab, settings: current });
      toast.success("Saved. Build the app again to put these changes on a phone.");
      await qc.invalidateQueries({ queryKey: ["platform", "mobile-apps"] });
      discard();
    } catch (err) {
      toast.error(messageOf(err, "Could not save the app settings"));
    } finally {
      setSaving(false);
    }
  };

  const onPicked = (items: MediaItem[]) => {
    setPicking(false);
    const url = items[0]?.url;
    if (url) set({ iconUrl: url });
  };

  return (
    <PageContainer>
      <PageHeader
        title="Mobile apps"
        description="The apps merchants install: how they look on a phone and which versions went out."
        aside={
          canEdit ? (
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={!dirty} onClick={discard}>
                Discard
              </Button>
              <Button size="sm" disabled={!dirty || !valid || saving} onClick={save}>
                {saving ? "Saving..." : "Save"}
              </Button>
            </div>
          ) : undefined
        }
      />

      <Tabs value={tab} onValueChange={(v) => setTab(v as AppKey)} className="flex-col">
        <TabsList>
          <TabsTrigger value="merchant-android">Android</TabsTrigger>
          <TabsTrigger value="merchant-ios">iOS</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="grid items-start gap-4 pt-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="grid gap-4">
            {app.platform === "ios" ? (
              <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">There is no iOS app yet. What you save here is kept for when it is built.</p>
            ) : null}
            <Card>
              <CardHeader>
                <CardTitle>Name and version</CardTitle>
                <CardDescription>Merchant app, {app.packageName}. This identifier never changes.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="app-name">Name under the icon</Label>
                  <Input id="app-name" value={current.appName} disabled={!canEdit} maxLength={30} onChange={(e) => set({ appName: e.target.value })} aria-describedby="app-name-hint" />
                  <p id="app-name-hint" className="text-xs text-muted-foreground">Phones cut off more than about 12 characters.</p>
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="app-version">Version of the next build</Label>
                  <Input id="app-version" value={current.versionName} disabled={!canEdit} maxLength={11} onChange={(e) => set({ versionName: e.target.value })} aria-invalid={!VERSION.test(current.versionName)} />
                  {!VERSION.test(current.versionName) ? <p className="text-xs text-destructive">Use a version such as 1.2.0.</p> : null}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Icon and launch screen</CardTitle>
                <CardDescription>A square PNG of at least 512 × 512 pixels.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={!canEdit} onClick={() => setPicking(true)} className="gap-1.5">
                    <ImagePlus className="size-3.5" /> {current.iconUrl ? "Replace icon" : "Choose icon"}
                  </Button>
                  {current.iconUrl && canEdit ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => set({ iconUrl: null })}>
                      Use the built-in icon
                    </Button>
                  ) : null}
                </div>
                <fieldset className="grid gap-2" disabled={!canEdit}>
                  <legend className="mb-1 text-sm font-medium">Kind of image</legend>
                  {([["logo", "A logo with a see-through background, placed on the colour below"], ["full", "A finished square design that fills the whole icon"]] as const).map(([value, label]) => (
                    <label key={value} className="flex items-start gap-2 text-sm">
                      <input type="radio" name="icon-style" value={value} checked={current.iconStyle === value} onChange={() => set({ iconStyle: value })} className="mt-0.5 size-4 accent-primary" />
                      {label}
                    </label>
                  ))}
                </fieldset>
                <div className="grid gap-4 sm:grid-cols-2">
                  <ColourField id="icon-background" label="Icon background" value={current.iconBackground} disabled={!canEdit} onChange={(v) => set({ iconBackground: v })} />
                  <ColourField id="splash-background" label="Launch screen colour" value={current.splashBackground} disabled={!canEdit} onChange={(v) => set({ splashBackground: v })} />
                </div>
              </CardContent>
            </Card>

            <ReleaseLog settings={current} disabled={!canEdit} onChange={(releases) => set({ releases })} />
          </div>

          <div className="grid gap-4 lg:sticky lg:top-4">
            <Card>
              <CardHeader>
                <CardTitle>Preview</CardTitle>
                <CardDescription>Each phone cuts the icon to its own shape.</CardDescription>
              </CardHeader>
              <CardContent className="flex justify-center gap-4">
                <IconPreview settings={current} shape="rounded-full" />
                <IconPreview settings={current} shape="rounded-[22px]" />
              </CardContent>
            </Card>
            {app.platform === "android" ? (
              <Card>
                <CardHeader>
                  <CardTitle>Get these changes onto a phone</CardTitle>
                  <CardDescription>A name, icon or colour is part of the app file, so installed apps do not change by themselves.</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 text-sm">
                  <ol className="list-decimal pl-5 text-muted-foreground">
                    <li>Save here.</li>
                    <li>Open the build page, press Run workflow and wait for it to finish.</li>
                    <li>Download the file and install it over the old app.</li>
                  </ol>
                  <Button variant="outline" size="sm" className="gap-1.5 justify-self-start" nativeButton={false} render={<a href={BUILD_URL} target="_blank" rel="noopener noreferrer" />}>
                    Open the build page <ExternalLink className="size-3.5" />
                  </Button>
                  {app.updatedAt ? <p className="text-xs text-muted-foreground">Last saved {new Date(app.updatedAt).toLocaleString()}{app.updatedByEmail ? ` by ${app.updatedByEmail}` : ""}.</p> : null}
                </CardContent>
              </Card>
            ) : null}
          </div>
        </TabsContent>
      </Tabs>
      <MediaPickerDialog open={picking} onOpenChange={setPicking} accept={["image"]} multiple={false} max={1} onSelect={onPicked} title="Choose app icon" />
    </PageContainer>
  );
}
