/**
 * Address and phone rules (ADR-040, ADR-072). The code and data live in `@bs/contracts` so that the admin apps, which do
 * not depend on the domain, use exactly the same ones; this is the server's entry to them.
 */
export * from "@bs/contracts/addresses";
