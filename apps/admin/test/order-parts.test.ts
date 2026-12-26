import { describe, expect, it } from "vitest";
import { formatStatusLabel } from "../src/components/order-parts.tsx";

describe("formatStatusLabel", () => {
  it("keeps COD and RTO acronyms uppercase while using sentence case", () => {
    expect(formatStatusLabel("cod_collected")).toBe("COD collected");
    expect(formatStatusLabel("cod_pending")).toBe("COD pending");
    expect(formatStatusLabel("rto")).toBe("RTO");
    expect(formatStatusLabel("partially_fulfilled")).toBe("Partially fulfilled");
    expect(formatStatusLabel("delivered")).toBe("Delivered");
  });
});
