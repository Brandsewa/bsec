import { AccountPageHead } from "@/components/account/AccountPageHead.tsx";
import React from "react";
import { getCustomerAddresses, listStorefrontMarkets } from "@bs/domain";
import { AddressBook } from "@/components/account/AddressBook.tsx";
import { accountContext } from "@/server/customer-session.ts";

export default async function AccountAddressesPage() {
  const ctx = await accountContext();
  if (!ctx) return null;
  const addresses = await getCustomerAddresses(ctx.store.rt._db.db, ctx.store.tenantId, ctx.customer.id);
  // The countries the store sells to; a store without markets sells in India only.
  const markets = await listStorefrontMarkets(ctx.store.rt, ctx.store.tenantId).catch(() => []);
  const countries = [...new Set(markets.flatMap((m) => m.countries))];
  return (
    <div className="space-y-4">
      <AccountPageHead title="Address" description="Where your orders are delivered." />
    <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)] p-4 sm:p-5">
      <h2 className="mb-3 text-base font-bold text-foreground">Saved addresses</h2>
      <AddressBook
        phone={ctx.customer.phone}
        countries={countries.length > 0 ? countries : ["IN"]}
        addresses={addresses.map((a) => ({
          id: a.id,
          name: a.name,
          phone: a.phone,
          line1: a.line1,
          line2: a.line2,
          landmark: a.landmark,
          city: a.city,
          stateCode: a.stateCode,
          pincode: a.pincode,
          country: a.country,
          type: a.type,
          isDefault: a.isDefault,
        }))}
      />
    </div>
    </div>
  );
}
