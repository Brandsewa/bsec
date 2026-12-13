import { useRouter } from "@tanstack/react-router";
import { hasPermission, type StorePermission } from "@bs/auth/permissions";

/**
 * What the signed-in member may do in the current store, for hiding actions they cannot use (ADR-058). Presentation only:
 * every action is still checked by the domain service. With no store context (a page rendered on its own) nothing is hidden.
 */
export function useAccess(): { can: (permission: StorePermission) => boolean; isOwnerOrAdmin: boolean } {
  const router = useRouter({ warn: false });
  const match = router?.state.matches.find((m) => m.routeId === "/_store");
  const store = (match?.context as { store?: { permissions?: string[]; role?: string } } | undefined)?.store;
  const permissions = store?.permissions;
  return {
    can: (permission) => !permissions || hasPermission(permissions, permission),
    isOwnerOrAdmin: !store?.role || store.role === "store_owner" || store.role === "store_admin",
  };
}
