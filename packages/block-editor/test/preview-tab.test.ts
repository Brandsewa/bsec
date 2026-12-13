import { afterEach, describe, expect, it, vi } from "vitest";
import { claimPreviewTab } from "../src/preview-tab.ts";
import { dataSignature } from "../src/signature.ts";

const listeners = new Set<(e: unknown) => void>();
vi.stubGlobal("window", {
  location: { href: "https://admin.example/" },
  addEventListener: (_t: string, f: (e: unknown) => void) => listeners.add(f),
  removeEventListener: (_t: string, f: (e: unknown) => void) => listeners.delete(f),
});

/** A stand-in preview tab; `answers` says whether the storefront in it replies. */
function fakeTab(answers: () => boolean) {
  const tab = {
    closed: false,
    opener: {} as unknown,
    close: vi.fn(),
    location: { replace: vi.fn() },
    postMessage: vi.fn((_data: unknown, origin: string) => {
      if (answers()) queueMicrotask(() => listeners.forEach((f) => f({ source: tab, origin, data: { type: "bs-preview:loading" } })));
    }),
  };
  return tab;
}

afterEach(() => listeners.clear());

describe("preview tab", () => {
  it("updates the open tab, and opens another only when that one stops answering or is closed", async () => {
    let answering = true;
    const made: Array<ReturnType<typeof fakeTab>> = [];
    const open = () => {
      made.push(fakeTab(() => answering));
      return made.at(-1) as unknown as Window;
    };
    const preview = (url: string) => claimPreviewTab("page:a", { open, wait: 20 }).show(url);

    expect(await preview("https://store.example/a?1")).toBe("opened");
    expect(made[0]?.opener).toBeNull();

    expect(await preview("https://store.example/a?2")).toBe("updated");
    expect(made).toHaveLength(1);
    expect(made[0]?.postMessage).toHaveBeenCalledWith({ type: "bs-preview:load", url: "https://store.example/a?2" }, "https://store.example");

    answering = false;
    expect(await preview("https://store.example/a?3")).toBe("opened");
    expect(made).toHaveLength(2);

    made[1]!.closed = true;
    expect(await preview("https://store.example/a?4")).toBe("opened");
    expect(made).toHaveLength(3);
  });

  it("reports a blocked pop-up and closes only its own blank tab when giving up", async () => {
    expect(await claimPreviewTab("page:b", { open: () => null }).show("https://store.example/b")).toBe("blocked");
    const tab = fakeTab(() => true);
    claimPreviewTab("page:c", { open: () => tab as unknown as Window }).cancel();
    expect(tab.close).toHaveBeenCalled();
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
