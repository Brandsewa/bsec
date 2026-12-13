import { describe, expect, it } from "vitest";
import {
  FINANCE_EXPORT_ROLES,
  hasPermission,
  manageableRoleNames,
  roleMayHold,
  STORE_PERMISSIONS,
  SYSTEM_STORE_ROLES,
  systemRoleDefinedPermissions,
} from "../src/index.ts";

describe("permissions", () => {
  it("lists all store permissions without duplicates", () => {
    expect(new Set(STORE_PERMISSIONS).size).toBe(STORE_PERMISSIONS.length);
    expect(STORE_PERMISSIONS.length).toBe(41); // 14 legacy + 15 capability families + 2 finance permissions + 1 orders.delete + 1 markets.manage (ADR-040) + 1 apps.manage (ADR-043) + 1 ai.manage (ADR-050) + 6 for editable roles (ADR-058)
  });

  it("checks system store roles delegation matrix (owner-approved 2026-10-04)", () => {
    // store_owner holds all permissions including payments.manage and finance.*
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "payments.manage")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "staff.manage")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "audit.read")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "settings.manage")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "finance.read")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "finance.write")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_owner, "orders.delete")).toBe(true);

    // store_admin lacks exactly payments.manage, holds staff.manage, audit.read, finance.*, orders.delete
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "payments.manage")).toBe(false);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "staff.manage")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "audit.read")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "domains.manage")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "orders.refund")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "orders.delete")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "finance.read")).toBe(true);
    expect(hasPermission(SYSTEM_STORE_ROLES.store_admin, "finance.write")).toBe(true);
  });

  it("has no catch-all: settings.write grants only itself, so an unticked permission stays off (ADR-058)", () => {
    expect(hasPermission(["settings.write"], "shipping.manage")).toBe(false);
    expect(hasPermission(["settings.write"], "domains.manage")).toBe(false);
  });

  it("lets a broader permission include the narrower one, never the reverse", () => {
    expect(hasPermission(["products.write"], "inventory.write")).toBe(true);
    expect(hasPermission(["inventory.write"], "products.write")).toBe(false);
    expect(hasPermission(["customers.read"], "leads.read")).toBe(true);
    expect(hasPermission(["leads.read"], "customers.read")).toBe(false);
  });

  it("grants only itself when a capability family is held directly", () => {
    const auditStaff = ["audit.read"];
    expect(hasPermission(auditStaff, "audit.read")).toBe(true);
    expect(hasPermission(auditStaff, "settings.read")).toBe(false);
    expect(hasPermission(auditStaff, "settings.manage")).toBe(false);
    expect(hasPermission(auditStaff, "settings.write")).toBe(false);
    expect(hasPermission(auditStaff, "payments.manage")).toBe(false);
    expect(hasPermission(auditStaff, "staff.manage")).toBe(false);

    const domainsStaff = ["domains.manage"];
    expect(hasPermission(domainsStaff, "domains.manage")).toBe(true);
    expect(hasPermission(domainsStaff, "settings.write")).toBe(false);
    expect(hasPermission(domainsStaff, "audit.read")).toBe(false);
  });

  it("gives each default role what its job needs and no more (ADR-058)", () => {
    const { store_finance, store_staff, store_marketer, store_developer } = SYSTEM_STORE_ROLES;
    expect(hasPermission(store_finance, "orders.refund")).toBe(true);
    expect(hasPermission(store_finance, "orders.write")).toBe(false);
    expect(hasPermission(store_staff, "orders.write")).toBe(true);
    expect(hasPermission(store_staff, "orders.refund")).toBe(false);
    expect(hasPermission(store_staff, "products.write")).toBe(false);
    expect(hasPermission(store_marketer, "content.write")).toBe(true);
    expect(hasPermission(store_marketer, "theme.publish")).toBe(false);
    expect(hasPermission(store_marketer, "customers.read")).toBe(false);
    expect(hasPermission(store_developer, "domains.manage")).toBe(true);
    for (const p of ["orders.read", "customers.read", "finance.read", "payments.manage", "staff.manage", "billing.read", "settings.write"] as const) {
      expect(hasPermission(store_developer, p)).toBe(false);
    }
    for (const role of [store_finance, store_staff, store_marketer, store_developer]) {
      expect(hasPermission(role, "exports.run")).toBe(false);
      expect(hasPermission(role, "staff.manage")).toBe(false);
    }
  });

  it("keeps payments for the owner and team management for owner and admin", () => {
    expect(roleMayHold("store_admin", "payments.manage")).toBe(false);
    expect(roleMayHold("store_admin", "staff.manage")).toBe(true);
    expect(roleMayHold("store_developer", "staff.manage")).toBe(false);
    expect(manageableRoleNames(["store_admin"])).not.toContain("store_admin");
    expect(manageableRoleNames(["store_staff"])).toEqual([]);
  });

  it("limits finance CSV export to the owner and admin roles", () => {
    expect([...FINANCE_EXPORT_ROLES]).toEqual(["store_owner", "store_admin"]);
    expect(FINANCE_EXPORT_ROLES).not.toContain("store_finance");
  });

  it("tops the store owner up to every permission (a stale stored role row cannot hide Payments), and no other role", () => {
    expect([...systemRoleDefinedPermissions("store_owner")]).toEqual([...STORE_PERMISSIONS]);
    expect(systemRoleDefinedPermissions("store_owner")).toContain("payments.manage");
    expect(systemRoleDefinedPermissions("store_admin")).toEqual([]);
    expect(systemRoleDefinedPermissions("store_finance")).toEqual([]);
  });
});
