import { getPublicAndroidAppConfig } from "@bs/domain";
import { server } from "@/server/runtime.ts";

/** What the Android app build puts into the app: name, icon and colours set in Super Admin, Mobile apps (ADR-064). Public. */
export async function GET() {
  try {
    return Response.json(await getPublicAndroidAppConfig(server().rt), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
