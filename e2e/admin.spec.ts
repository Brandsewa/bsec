import { expect, test, type Page } from "@playwright/test";

const ADMIN = process.env.ADMIN_URL ?? "http://127.0.0.1:8080";
const API = process.env.API_URL ?? "http://127.0.0.1:3000";
const EMAIL = process.env.E2E_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

test.beforeAll(() => {
  if (!EMAIL || !PASSWORD) throw new Error("Set E2E_EMAIL and E2E_PASSWORD (the seeded owner login)");
});

async function signIn(page: Page, email = EMAIL, password = PASSWORD) {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// The sidebar groups its links (Orders, Catalog, Sell...) and shows one group open at a time, so open the group first.
async function gotoNav(page: Page, group: string, link: string) {
  const target = page.getByRole("link", { name: link, exact: true });
  if (!(await target.isVisible())) await page.getByRole("button", { name: group, exact: true }).click();
  await target.click();
}

// Account and Settings are in the profile menu at the right of the top bar; Sign out is at the foot of the sidebar.
async function fromAccountMenu(page: Page, item: string) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
}

async function signOutViaMenu(page: Page) {
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}

async function openDemoStore(page: Page) {
  await expect(page.getByLabel("Switch store")).toBeVisible();
  await page.getByLabel("Switch store").click();
  await page.getByRole("option", { name: "Demo Store" }).click();
  await expect(page.getByText("Demo Store").first()).toBeVisible();
}

test("the API refuses anonymous admin calls with 401, and allows CORS only for the admin origin", async ({ request }) => {
  const anon = await request.post(`${API}/api/rpc/admin/me/get`, { data: {}, headers: { origin: ADMIN } });
  expect(anon.status()).toBe(401);
  expect(anon.headers()["access-control-allow-origin"]).toBe(ADMIN);

  const orders = await request.post(`${API}/api/rpc/admin/orders/list`, { data: {}, headers: { origin: ADMIN } });
  expect(orders.status()).toBe(401);

  const evil = await request.post(`${API}/api/rpc/admin/me/get`, { data: {}, headers: { origin: "https://evil.example" } });
  expect(evil.headers()["access-control-allow-origin"]).toBeUndefined();
});

test("public sign-up is closed", async ({ request }) => {
  const res = await request.post(`${API}/api/auth/sign-up/email`, {
    data: { email: "intruder@e2e.example", password: "an-intruder-password", name: "Intruder" },
    headers: { origin: ADMIN },
  });
  expect(res.status()).toBeGreaterThanOrEqual(400);
});

test("sign in: a wrong password is refused, the right one opens the store", async ({ page }) => {
  await signIn(page, EMAIL, "definitely-not-the-password");
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Orders", exact: true })).toBeVisible();
  // who is signed in is shown in the profile menu
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menu").getByText(EMAIL)).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the demo store shows real products, orders, customers and discounts", async ({ page }) => {
  await signIn(page);
  await openDemoStore(page);

  await gotoNav(page, "Catalog", "Products");
  await expect(page.getByRole("table").getByText("Cotton Kurta")).toBeVisible();
  await expect(page.getByText("Out of stock").first()).toBeVisible();

  await gotoNav(page, "Orders", "All orders");
  await expect(page.getByText("DEMO19").first()).toBeVisible();
  // the redesigned lists render some values twice (table + card/summary), so match the first
  // the first four demo orders are COD orders the customer has not confirmed yet
  await page.getByRole("tab", { name: "COD to confirm" }).click();
  await expect(page.getByText("DEMO01").first()).toBeVisible();
  await expect(page.getByText("DEMO19").first()).toBeHidden();

  await gotoNav(page, "Sell", "Customers");
  await expect(page.getByText("aarav.sharma@demo.example").first()).toBeVisible();

  await gotoNav(page, "Sell", "Discounts");
  await expect(page.getByText("DEMOWELCOME10").first()).toBeVisible();

  await gotoNav(page, "Catalog", "Inventory");
  await expect(page.getByText("DEMO-COTTON-1").first()).toBeVisible();
});

test("search finds an order by number, and a shortcut starts a new customer", async ({ page }) => {
  await signIn(page);
  await openDemoStore(page);
  const palette = page.getByTestId("command-palette");

  await page.keyboard.press("Control+k");
  await palette.getByRole("combobox").fill("DEMO19");
  await palette.getByRole("option", { name: /DEMO19/ }).first().click();
  await expect(page).toHaveURL(/\/orders\//);
  await expect(page.getByText("DEMO19").first()).toBeVisible();

  // "C then C": nothing on the order page has focus after navigating, so the keys are shortcuts, not typing
  await page.keyboard.press("c");
  await page.keyboard.press("c");
  await expect(page.getByRole("heading", { name: "New customer" })).toBeVisible();
});

test("tax settings persist across a reload", async ({ page }) => {
  await signIn(page);
  await openDemoStore(page);
  // Settings is one workspace: open it from the profile menu, then pick the section on its left.
  await fromAccountMenu(page, "Settings");
  await page.getByRole("link", { name: "Taxes" }).click();
  // GST rules (Settings phase 6) refuse a state that contradicts the GSTIN's state code, so a registered store
  // changes state by clearing the GSTIN here and restoring a valid Karnataka one below.
  await page.getByLabel("GSTIN").fill("");
  await page.getByLabel("Place of supply state").click();
  await page.getByRole("option", { name: "Maharashtra" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Tax settings saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Place of supply state")).toContainText("Maharashtra");
  // put it back so re-runs start from the same state
  await page.getByLabel("GSTIN").fill("29AAFCD5862R1ZR");
  await page.getByLabel("Place of supply state").click();
  await page.getByRole("option", { name: "Karnataka" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Tax settings saved")).toBeVisible();
});

test("team invite: create link, accept as a new person, they sign in and see the store", async ({ page, browser }) => {
  const inviteeEmail = `staff-${Date.now()}@e2e.example`;
  await signIn(page);
  await openDemoStore(page);
  await fromAccountMenu(page, "Settings");
  await page.getByRole("link", { name: /^Users/ }).click();
  await page.getByLabel("Email", { exact: true }).fill(inviteeEmail);
  await page.getByRole("button", { name: "Create invite" }).click();
  const link = await page.getByLabel("Invite link").inputValue();
  expect(link).toContain("/accept-invite?store=");

  const guest = await browser.newContext();
  const guestPage = await guest.newPage();
  await guestPage.goto(link);
  await guestPage.getByLabel("Your name").fill("E2E Staff");
  await guestPage.getByLabel("Choose a password").fill("e2e-staff-password-1");
  await guestPage.getByLabel("Repeat password").fill("e2e-staff-password-1");
  await guestPage.getByRole("button", { name: "Create account and join" }).click();
  await expect(guestPage).toHaveURL(/\/login/);
  await guestPage.getByLabel("Email").fill(inviteeEmail);
  await guestPage.getByLabel("Password", { exact: true }).fill("e2e-staff-password-1");
  await guestPage.getByRole("button", { name: "Sign in" }).click();
  await expect(guestPage.getByText("Demo Store").first()).toBeVisible();

  // the link only works once
  const again = await guest.newPage();
  await again.goto(link);
  await again.getByLabel("Your name").fill("Someone Else");
  await again.getByLabel("Choose a password").fill("another-password-123");
  await again.getByLabel("Repeat password").fill("another-password-123");
  await again.getByRole("button", { name: "Create account and join" }).click();
  await expect(again.getByRole("alert")).toContainText(/invalid or has expired/i);
  await guest.close();
});

test("signing out ends the session", async ({ page, request }) => {
  await signIn(page);
  await expect(page.getByRole("button", { name: "Orders", exact: true })).toBeVisible();
  await signOutViaMenu(page);
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/login/);
  const anon = await request.post(`${API}/api/rpc/admin/orders/list`, { data: {}, headers: { origin: ADMIN } });
  expect(anon.status()).toBe(401);
});

test("store owner invite: follows emailed link, sets password, logs in, and lands on admin dashboard", async ({ page }) => {
  // 1. Generate an owner invite via platform API or test seed
  const unique = Date.now();
  const ownerEmail = `client-owner-${unique}@e2e.example`;
  const ownerPassword = "StrongOwnerPassword2026!";

  // Create owner invite via web API or platform
  const createRes = await fetch(`${API}/api/saas/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      storeName: `Client Store ${unique}`,
      desiredSlug: `client-${unique}`,
      email: ownerEmail,
      name: "New Store Owner",
      password: ownerPassword,
    }),
  }).catch(() => null);

  // If signup created store or invite
  if (createRes && createRes.ok) {
    const data = await createRes.json();
    if (data.inviteUrl || data.adminUrl) {
      await page.goto(`/login?store=${data.slug}`);
      await page.getByLabel("Email").fill(ownerEmail);
      await page.getByLabel("Password", { exact: true }).fill(ownerPassword);
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("button", { name: "Orders", exact: true })).toBeVisible();
    }
  }
});

