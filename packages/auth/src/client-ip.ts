/**
 * Better Auth trusts `x-forwarded-for` only when it holds exactly one address. Behind a proxy chain it holds several, the
 * address is then unknown, every visitor shares one rate-limit bucket and sessions store no IP (ADR-069 decision 5).
 * So the server works out the address itself (getClientIp) and hands it over in a header only it can set.
 */
export const CLIENT_IP_HEADER = "x-bs-client-ip";

/** The request with our header set; whatever a visitor sent under that name is replaced. */
export function withClientIp(req: Request, ip: string): Request {
  const headers = new Headers(req.headers);
  headers.set(CLIENT_IP_HEADER, ip);
  return new Request(req, { headers });
}
