import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Gift } from "lucide-react";
import { Button, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@bs/ui";
import { CHANGELOG_AREA_NAMES, CHANGELOG_LABEL_NAMES } from "@bs/contracts";
import { orpc } from "../lib/orpc.ts";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** The top bar's "What's new" (ADR-076): the latest changelog entries, with a dot until they have been opened. */
export function WhatsNewButton() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useQuery({ ...orpc.admin.account.whatsNew.queryOptions(), staleTime: 5 * 60_000 });
  const seen = useMutation(orpc.admin.account.markWhatsNewSeen.mutationOptions());
  const data = query.data;

  const show = () => {
    setOpen(true);
    if (data?.unread) seen.mutate(undefined, { onSuccess: () => void queryClient.invalidateQueries({ queryKey: orpc.admin.account.whatsNew.key() }) });
  };

  return (
    <>
      <Button variant="ghost" size="icon" className="relative" aria-label={data?.unread ? "What's new, unread updates" : "What's new"} onClick={show}>
        <Gift aria-hidden />
        {data?.unread ? <span aria-hidden className="absolute end-1.5 top-1.5 size-2 rounded-full bg-brand" /> : null}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>What's new</SheetTitle>
            <SheetDescription>The latest changes to BCOM.</SheetDescription>
          </SheetHeader>
          <div className="space-y-5 px-4 pb-6">
            {query.isError ? <p role="alert" className="text-sm text-destructive">The updates could not be loaded.</p> : null}
            {data && data.entries.length === 0 ? <p className="text-sm text-muted-foreground">No updates yet.</p> : null}
            {data?.entries.map((e) => (
              <article key={e.slug} className="space-y-1">
                <p className="text-xs text-muted-foreground">
                  {CHANGELOG_LABEL_NAMES[e.label]} · {CHANGELOG_AREA_NAMES[e.area]} · <time dateTime={e.publishedAt}>{day(e.publishedAt)}</time>
                </p>
                <h3 className="text-sm font-semibold text-foreground">
                  <a href={e.url} target="_blank" rel="noopener" className="underline-offset-2 hover:underline">{e.title}</a>
                </h3>
                <p className="text-sm text-muted-foreground">{e.summary}</p>
                {e.tryPath ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setOpen(false);
                      void navigate({ to: e.tryPath as string });
                    }}
                  >
                    Try it
                  </Button>
                ) : null}
              </article>
            ))}
            {data ? (
              <Button variant="outline" nativeButton={false} render={<a href={data.siteUrl} target="_blank" rel="noopener" />}>
                See all updates
              </Button>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
