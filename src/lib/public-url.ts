/**
 * The app's public origin and safe in-app destinations.
 *
 * Why this exists: behind a reverse proxy (Render, Cloudflare) the URL a
 * Next.js route handler sees is the server's *internal* address. On Render
 * that is `https://localhost:10000` (the container's PORT plus the proxy's
 * x-forwarded-proto). Building redirects from `request.nextUrl.origin` sent
 * users who had just signed in with Google to that address.
 *
 * Rules:
 * 1. A configured NEXT_PUBLIC_APP_URL wins when it is a valid http(s) URL
 *    (path and trailing slash are dropped; only the origin is used).
 * 2. Otherwise the host the browser used: the proxy's x-forwarded-host,
 *    then Host. Unlike the request URL, these carry the public domain on
 *    Render.
 * 3. In development the fallback is http://localhost:3000. In production
 *    there is no hard-coded fallback domain: the error says what to set.
 *
 * Redirect responses inside the app use *relative* Location headers, so the
 * browser resolves them against the address it is actually on; this origin
 * is only needed where an absolute URL is unavoidable (the OAuth success and
 * failure URLs given to Appwrite).
 */

export class PublicUrlError extends Error {}

export interface OriginInput {
  configured?: string | null;
  headers: {
    host?: string | null;
    forwardedHost?: string | null;
    forwardedProto?: string | null;
  };
  nodeEnv?: string;
}

/** Parse a configured URL down to its origin, or null if it is not usable. */
export function parseOrigin(value: string | null | undefined): URL | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

/** First value of a possibly comma-separated forwarded header. */
const firstHeaderValue = (value?: string | null) => value?.split(",")[0]?.trim() || null;

/** A bare host[:port] (no scheme, path or credentials). */
const HOST_RE = /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i;

export function resolvePublicOrigin({ configured, headers, nodeEnv = process.env.NODE_ENV }: OriginInput): string {
  const production = nodeEnv === "production";

  const fromConfig = parseOrigin(configured);
  if (fromConfig) return fromConfig.origin;

  const host = firstHeaderValue(headers.forwardedHost) ?? firstHeaderValue(headers.host);
  if (host && HOST_RE.test(host)) {
    const proto = firstHeaderValue(headers.forwardedProto);
    const scheme = proto === "http" || proto === "https" ? proto : production ? "https" : "http";
    return `${scheme}://${host}`.toLowerCase();
  }

  if (!production) return "http://localhost:3000";

  throw new PublicUrlError(
    "Cannot determine the public URL of the app. Set NEXT_PUBLIC_APP_URL to the deployed address (for example https://your-app.example.com) and rebuild.",
  );
}

/** Pages that must never be used as a post-login destination (they would loop). */
const NOT_A_DESTINATION = ["/sign-in", "/sign-up", "/oauth"];

/**
 * A same-site path to continue to after signing in, or "/" when the value is
 * missing or unsafe. Blocks open redirects: absolute URLs, protocol-relative
 * "//host", backslash tricks ("/\\host"), control characters, and the auth
 * pages themselves.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string") return "/";
  const raw = value.trim();
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (raw.length > 2048 || /[\u0000-\u001f\u007f\\]/.test(raw)) return "/";

  let parsed: URL;
  try {
    parsed = new URL(raw, "http://app.invalid");
  } catch {
    return "/";
  }
  if (parsed.origin !== "http://app.invalid") return "/";
  if (NOT_A_DESTINATION.some((p) => parsed.pathname === p || parsed.pathname.startsWith(`${p}/`))) return "/";

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}
