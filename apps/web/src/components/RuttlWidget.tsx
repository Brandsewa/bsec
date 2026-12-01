import { createElement } from "react";

const RUTTL_PROJECT_ID = "0fRYAZqvnd7L29QYWUhA";
/** The ruttl/scripts commit that was `main` on 2026-12-01, and the sha384 of its ruttl.min.js. */
const RUTTL_COMMIT = "0327aa6ca114f682c253631e1c3df4c7a936e0a4";
const RUTTL_SRI = "sha384-lNeC+0WWo0ZfHFYEnLf4QKEIeID/Sg1VcN9/cVZKfFdcMKPrinIol+E97D2kJn33";
/** Ruttl bug tracking runs only on the platform site and the one review store, never on other tenants. */
const RUTTL_HOSTS = ["bcom.si", "www.bcom.si", "brandsewa.bcom.si"];

export function RuttlWidget({ host, nonce }: { host: string; nonce?: string | undefined }) {
  if (!RUTTL_HOSTS.includes((host.split(":")[0] ?? "").toLowerCase())) return null;
  return (
    <>
      {createElement("ruttl-widget", { "project-id": RUTTL_PROJECT_ID })}
      {/* A plain server-rendered tag, not next/script: that is a client component and pushes the product page over its JS budget.
          Pinned to a commit with Subresource Integrity (Modern Web Guidance `secure-external-subresources`): `@main` let any push
          to that repository run on our pages. To update: pick a new commit, hash the file (`openssl dgst -sha384 -binary | openssl base64 -A`). */}
      <script
        src={`https://cdn.jsdelivr.net/gh/ruttl/scripts@${RUTTL_COMMIT}/ruttl.min.js`}
        integrity={RUTTL_SRI}
        nonce={nonce}
        crossOrigin="anonymous"
        referrerPolicy="no-referrer"
        async
      />
    </>
  );
}
