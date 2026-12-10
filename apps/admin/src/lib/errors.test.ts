import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors.ts";

const forbidden = (message: string) => new ORPCError("FORBIDDEN", { message });

describe("errorMessage on a refusal", () => {
  it("keeps the generic sentence for a missing permission", () => {
    expect(errorMessage(forbidden("Missing required permission 'domains.manage'"))).toBe("You do not have permission to do that.");
    expect(errorMessage(forbidden("missing required permission 'orders.read'"))).toBe("You do not have permission to do that.");
  });

  it("shows a plan limit or store status as the reason", () => {
    expect(errorMessage(forbidden("Custom domain quota exceeded: your current plan/tier limit allows 1 custom domains (currently 1)."))).toContain("limit allows 1");
    expect(errorMessage(forbidden("custom domains cannot be added while the store is 'suspended'"))).toBe("Custom domains cannot be added while the store is 'suspended'");
  });
});
