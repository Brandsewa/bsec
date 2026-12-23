import { toast } from "@bs/ui";
import { client } from "./orpc.ts";
import { errorMessage } from "./errors.ts";

/** Opens a theme as a storefront page in a new tab. */
export async function openThemePreview(input: { kind: "template" | "copy" | "live"; ref?: string }): Promise<void> {
  // The tab is opened inside the click: opened after the request it would be blocked as a pop-up.
  const tab = window.open("", "_blank");
  try {
    const { url } = await client.admin.themes.previewLink({ kind: input.kind, ref: input.ref ?? "" });
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else window.location.assign(url);
  } catch (e) {
    tab?.close();
    toast.error(`Could not open the preview: ${errorMessage(e)}`);
  }
}
