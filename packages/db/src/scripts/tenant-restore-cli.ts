/**
 * node dist/tenant-restore.js <store-id> [--apply]   (infra/runbooks/TENANT-RESTORE.md)
 * RESTORE_SOURCE_URL is the scratch copy, RESTORE_TARGET_URL the live database; both superuser connections.
 */
import { restoreTenant } from "./tenant-restore.ts";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const tenantId = args.find((a) => !a.startsWith("--"));
if (!tenantId) throw new Error("Usage: tenant-restore <store-id> [--apply]");

const result = await restoreTenant({ sourceUrl: need("RESTORE_SOURCE_URL"), targetUrl: need("RESTORE_TARGET_URL"), tenantId, apply });

if (result.tables.length) console.table(result.tables);
else console.log("The store's rows already match the copy.");
console.log(`${result.restoredTables} store tables compared. Left as they are on the live database: ${result.keptTables.join(", ")}`);
if (result.broken.length) console.log(`A real run would refuse. Broken references:\n${result.broken.join("\n")}`);
console.log(result.applied ? "Restore committed." : "Dry run: nothing was changed. Add --apply to do it.");
