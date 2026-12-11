import { describe, expect, it, vi } from "vitest";
import { claimPreviewTab } from "../src/preview-tab.ts";
import { dataSignature } from "../src/signature.ts";

const fakeWindow = () => ({ closed: false, opener: {} as unknown, focus: vi.fn(), close: vi.fn(), location: { replace: vi.fn() } });

describe("preview tab", () => {
  it("opens once per page, then reloads that tab until it is closed", () => {
    const win = fakeWindow();
    const open = vi.fn(() => win as unknown as Window);
    const first = claimPreviewTab("page:a", open);
    expect(first.reused).toBe(false);
    expect(win.opener).toBeNull();
    first.show("https://store.example/a?1");

    const again = claimPreviewTab("page:a", open);
    again.show("https://store.example/a?2");
    expect(again.reused).toBe(true);
    expect(open).toHaveBeenCalledTimes(1);
    expect(win.location.replace).toHaveBeenLastCalledWith("https://store.example/a?2");

    again.cancel();
    expect(win.close).not.toHaveBeenCalled();

    win.closed = true;
    expect(claimPreviewTab("page:a", open).reused).toBe(false);
    expect(open).toHaveBeenCalledTimes(2);
  });
});

describe("render data signature", () => {
  const id = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
  const card = (item: Record<string, unknown>, extra: Record<string, unknown> = {}) => [{ id: "m", type: "MultiCard" as const, version: 1, props: { items: [item], ...extra } }];

  it("changes when any picture field changes, so the new picture is fetched without a reload", () => {
    const base = dataSignature(card({ heading: "a" }));
    for (const field of ["imageMediaId", "bgMediaId", "iconMediaId"]) expect(dataSignature(card({ heading: "a", [field]: id(1) }))).not.toBe(base);
    expect(dataSignature(card({ heading: "a" }, { cardBgMediaId: id(2) }))).not.toBe(base);
    expect(dataSignature(card({ heading: "a" }, { background: { mediaId: id(3) } }))).not.toBe(base);
  });

  it("does not change while text is typed", () => {
    expect(dataSignature(card({ heading: "ab" }))).toBe(dataSignature(card({ heading: "a" })));
  });
});
