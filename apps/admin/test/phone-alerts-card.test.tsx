import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

// The card and its push helpers are browser code; these are the only globals a server render touches.
vi.hoisted(() => {
  vi.stubGlobal("window", { addEventListener: () => undefined, matchMedia: () => ({ matches: false }), location: { protocol: "http:", hostname: "localhost", port: "5173" } });
});

const { PhoneAlertsCard } = await import("../src/components/mobile/phone-alerts-card.tsx");
const { orpc } = await import("../src/lib/orpc.ts");

function render(config: { publicKey: string | null; eligible: boolean; appPush: boolean }) {
  const client = new QueryClient();
  client.setQueryData(orpc.admin.notifications.pushConfig.queryOptions().queryKey, config);
  return renderToString(React.createElement(QueryClientProvider, { client }, React.createElement(PhoneAlertsCard, {})));
}

describe("phone alerts card", () => {
  it("says so when the platform has no push keys, instead of disappearing", () => {
    expect(render({ publicKey: null, eligible: true, appPush: false })).toContain("not switched on for this platform");
  });

  it("stays hidden for a role that receives no store alerts", () => {
    expect(render({ publicKey: null, eligible: false, appPush: false })).toBe("");
  });
});
