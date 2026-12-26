import { isAppActive } from "@bs/domain";
import React from "react";
import { notFound } from "next/navigation";
import { AuthShell } from "@bs/ui";
import { LoginForm } from "@/components/account/LoginForm.tsx";
import { AccountSidebar } from "@/components/account/AccountSidebar.tsx";
import { getB2bBuyer, isCustomerEmailCodeAvailable } from "@bs/domain";
import { currentCustomer, resolveStore } from "@/server/customer-session.ts";
import { getCachedStoreName } from "@/server/cached-storefront.ts";

/** Wraps every /account page: shows sign-in for a visitor, the account navigation for a signed-in shopper. */
export async function AccountGate({ children }: { children: React.ReactNode }) {
  const store = await resolveStore();
  if (!store) notFound();
  const customer = await currentCustomer(store);
  const storeName = await getCachedStoreName(store.tenantId).catch(() => "Store");

  if (!customer) {
    const emailCode = await isCustomerEmailCodeAvailable(store.rt._db.db, store.tenantId).catch(() => false);
    return (
      <AuthShell
        variant="store"
        brand={{ name: storeName }}
        title="Sign in"
        description="Sign in to view your orders, make a payment and manage your account details."
      >
        <LoginForm emailCode={emailCode} />
      </AuthShell>
    );
  }

  // Trade buyers get the order sheet; a failed check only hides the link.
  const trade = Boolean(await getB2bBuyer(store.rt, store.tenantId, customer.id).catch(() => null));
  const bookings = await isAppActive(store.rt, store.tenantId, "bookings").catch(() => false);

  const displayName = customer.name || customer.phone || "My account";
  // guest accounts carry a placeholder address that is not worth showing
  const showEmail = Boolean(customer.email) && !/@(customer\.store|phone\.invalid)$/i.test(customer.email);
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0)).join("") || "?";

  // same container as the header and pages: the theme's site width plus the 2.5rem side padding the header row uses
  return (
    <div className="bs-account mx-auto w-full px-4 py-5 sm:px-6 sm:py-8 lg:max-w-[calc(var(--bs-site-w-d,1200px)+5rem)] lg:px-10">
      <AccountSidebar initials={initials} name={displayName} email={showEmail ? customer.email : null} trade={trade} bookings={bookings}>
        {children}
      </AccountSidebar>
    </div>
  );
}
