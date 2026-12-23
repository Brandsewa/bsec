/**
 * Ruttl bug-tracking widget, loaded only for the stores listed in RUTTL_STORE_HOSTS (a QA/review store), never for other
 * merchants. The admin is one app for every store, so the check runs after sign-in against the active store's address.
 */
const RUTTL_PROJECT_ID = "0fRYAZqvnd7L29QYWUhA";
const RUTTL_STORE_HOSTS = ["brandsewa.bcom.si"];
/**
 * Pinned to one commit and checked against its hash (Modern Web Guidance `secure-external-subresources`), the same pair as the
 * storefront's RuttlWidget.tsx: `@main` let any push to that repository run inside a signed-in admin.
 */
const RUTTL_COMMIT = "0327aa6ca114f682c253631e1c3df4c7a936e0a4";
const RUTTL_SRI = "sha384-lNeC+0WWo0ZfHFYEnLf4QKEIeID/Sg1VcN9/cVZKfFdcMKPrinIol+E97D2kJn33";

export function loadRuttlForStore(storefrontUrl: string | undefined): void {
  if (!storefrontUrl || document.querySelector("ruttl-widget")) return;
  let host: string;
  try {
    host = new URL(storefrontUrl).hostname.toLowerCase();
  } catch {
    return;
  }
  if (!RUTTL_STORE_HOSTS.includes(host)) return;
  const widget = document.createElement("ruttl-widget");
  widget.setAttribute("project-id", RUTTL_PROJECT_ID);
  document.body.appendChild(widget);
  const script = document.createElement("script");
  script.src = `https://cdn.jsdelivr.net/gh/ruttl/scripts@${RUTTL_COMMIT}/ruttl.min.js`;
  script.integrity = RUTTL_SRI;
  script.crossOrigin = "anonymous";
  script.referrerPolicy = "no-referrer";
  script.async = true;
  document.body.appendChild(script);
}
