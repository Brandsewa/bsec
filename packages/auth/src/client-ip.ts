/**
 * Better Auth trusts `x-forwarded-for` only when it holds exactly one address. Behind a proxy chain it holds several, the
 * address is then unknown, every visitor shares one rate-limit bucket and sessions store no IP (ADR-069 decision 5).
 * So the server works out the address itself (getClientIp) and hands it over in a header only it can set.
 */
export const CLIENT_IP_HEADER = "x-bs-client-ip";

/**
 * The request with our header set; whatever a visitor sent under that name is replaced. Built from the URL and body,
 * never `new Request(req, ...)`: a framework's request object (Next.js in a production build) is not one the runtime's
 * constructor recognises, and every sign-in failed with "Failed to parse URL from [object Request]".
 */
export async function withClientIp(req: Request, ip: string): Promise<Request> {
  const headers = new Headers(req.headers);
  headers.set(CLIENT_IP_HEADER, ip);
  const body = req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer();
  return new Request(req.url, { method: req.method, headers, body });
}
