/**
 * Operator tool: add the store's country code to old phone numbers (ADR-072). Run from the worker container's terminal:
 *   STORE_SLUG=<slug> node dist/normalise-phones.js            # dry run: only counts, writes nothing
 *   STORE_SLUG=<slug> APPLY=1 node dist/normalise-phones.js    # writes
 * It prints counts only, never a number.
 */
import { createRuntime, normaliseStorePhones } from "@bs/domain";

const url = process.env.DATABASE_URL_RW;
if (!url) throw new Error("Missing env DATABASE_URL_RW");
const slug = process.env.STORE_SLUG;
if (!slug) throw new Error("Set STORE_SLUG");

const rt = createRuntime({ service: "worker", databaseUrl: url, poolMax: 1 });
try {
  console.log(JSON.stringify(await normaliseStorePhones(rt._db.db, { tenantSlug: slug, apply: process.env.APPLY === "1" })));
} finally {
  await rt._db.close();
}
