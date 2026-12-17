# Google sign-in redirected to `https://localhost:10000/`

## Symptom

After signing in with Google, the browser ended up on `https://localhost:10000/` instead of Jira Masala.

## Root cause (reproduced)

The OAuth callback route (`src/app/oauth/route.ts`) built its final redirect from the URL of the incoming request:

```ts
// before commit a4da226 (src/app/oauth/route.ts)
return NextResponse.redirect(`${request.nextUrl.origin}/`);
```

In a Next.js **route handler** running behind a reverse proxy, `request.nextUrl` and `request.url` hold the server's *internal* address, not the public one. On Render:

- the app listens on `PORT=10000` (Render's default), so the host is `localhost:10000`;
- the proxy forwards `X-Forwarded-Proto: https`, so the scheme becomes `https`.

That produces `https://localhost:10000`.

**Reproduced locally:**

1. Ran a production build with `next start` on port 10000.
2. Added a temporary route that returns `request.nextUrl.origin`. It was deleted afterwards.
3. Sent the headers Render's proxy sends: `Host: jira-masala.onrender.com` and `X-Forwarded-Proto: https`.

The route returned:

```json
{"nextUrlOrigin":"https://localhost:10000","url":"https://localhost:10000/origin-probe"}
```

This happened even though the Host header carried the public domain, so the request URL cannot be trusted for building redirects.

Middleware is not affected: Next.js converts same-origin middleware redirects into relative `Location` headers, which an existing E2E test asserts. Route handlers get no such conversion.

**History:**
- Commit `a4da226` ("another fix:auth", currently `main`) moved the redirect to `NEXT_PUBLIC_APP_URL`. In production it falls back to a hard-coded `https://jira-masala.onrender.com`.
- In development it still falls back to `request.nextUrl.origin`.
- The live site's browser bundle has `NEXT_PUBLIC_APP_URL` set to `https://jira-masala.onrender.com`. So if you still see `localhost:10000`, the most likely explanation is that **the deployed build predates `a4da226`**: Render did not redeploy, or the deploy failed.
- From outside, I could not tell which commit is live. The success path is the only one that differs between the two versions, and it needs a real sign-in.

### A second problem in the same flow

The session cookie is `SameSite=Strict`. The callback set it, then answered with a redirect, while the whole redirect chain had started at Appwrite/Google, which is a different site. Browsers do not send Strict cookies on the next request in such a chain. So the request for `/` arrived without a session, and the user saw the sign-in page again: a "signed in but not really" loop that only cleared on a manual reload.

## Fix

| File | Change |
|---|---|
| `src/lib/public-url.ts` (new) | `resolvePublicOrigin()`: configured `NEXT_PUBLIC_APP_URL` (validated, origin only), then `X-Forwarded-Host`, then `Host`. Development falls back to `http://localhost:3000`. **Production has no hard-coded domain**: it throws a clear error saying what to set. `safeNextPath()` validates post-login destinations against open redirects |
| `src/lib/oauth.ts` | The success URL is `<public origin>/oauth` and the failure URL `<public origin>/sign-in?error=oauth`. Accepts a `next` path, validates it, and keeps it in a 10-minute HTTP-only cookie (`jm-oauth-next`, `SameSite=Lax`, path `/oauth`) |
| `src/app/oauth/route.ts` | Error redirects are **relative** (`303 Location: /sign-in?error=oauth`), so they can never point at the server's internal host. On success, sets the session cookie and returns a small first-party page that continues to the validated destination, so the Strict session cookie is sent. Sends `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, because the callback URL carries a one-time secret |
| `next.config.mjs` | `/oauth` gets `Referrer-Policy: no-referrer`, overriding the global policy |
| `src/app/(auth)/sign-in/page.tsx`, `sign-in-card.tsx` | Pass the validated `next` through to the Google/GitHub buttons. Any `error` parameter (ours, or the one Appwrite writes onto the failure URL) shows a friendly message. The provider's text is never shown |
| `src/middleware.ts` | Comment only: documents why its redirect stays relative |
| `src/features/auth/constants.ts` | `OAUTH_NEXT_COOKIE` |

## External configuration to check

I did not change any external settings, and none are strictly required by this code fix if the values below are already correct. Check them in this order.

### Render (production web service), Environment
- `NEXT_PUBLIC_APP_URL` must be the public address with no trailing path, for example `https://jira-masala.onrender.com`, or your custom domain if you use one. It is **inlined at build time**, so after changing it you must trigger a new deploy with a build.
- **Deploys:** confirm the latest deploy is from `main` at `a4da226` or later (or from this branch once merged) and that it succeeded. A stale deploy is the most likely reason the symptom still appears today.

### Appwrite Console (production project), Overview → Platforms
- A **Web** platform whose hostname is the production host (`jira-masala.onrender.com`, or the custom domain). Appwrite rejects success and failure URLs on unregistered hosts.
- For local development, also a Web platform for `localhost`, only if you sign in with Google locally.

### Appwrite Console, Auth → Settings → Google
- The provider is enabled with the Google client ID and secret. Values are not shown here.
- Appwrite displays a **redirect URI**. That exact URI must be registered in Google Cloud.

### Google Cloud Console, APIs & Services → Credentials → the OAuth client
- **Authorized redirect URIs** must contain the URI from Appwrite's Google provider dialog. It has the form `<APPWRITE_ENDPOINT>/account/sessions/oauth2/callback/google/<PROJECT_ID>`. Copy it from Appwrite rather than typing it.
- It must **not** contain a Jira Masala URL or any `localhost` URL. Google returns to Appwrite, and Appwrite then returns to Jira Masala.

## Tests

- `tests/unit/public-url.test.ts` (28 tests):
  - configured URL wins over headers and is reduced to its origin;
  - Render-like headers give `https://jira-masala.onrender.com`, never `localhost:10000`;
  - comma-separated forwarded headers;
  - invalid configuration and hosts are ignored or rejected;
  - local development defaults;
  - production with nothing to go on gives an actionable error;
  - `safeNextPath` rejects absolute and protocol-relative URLs, backslash tricks, control characters, CRLF, `javascript:`, auth-page loops and oversized values.
- `tests/e2e/oauth.spec.ts` (7 tests) uses a simulated provider in the emulator, served from `127.0.0.1` so the return trip is cross-site, like the real one:
  - from a protected page: sign-in with `?next=`, then Google, then Continue, then back on that page signed in. The session survives a reload. Appwrite received `success=<app>/oauth` and `failure=<app>/sign-in?error=oauth`. The browser never visited any other origin or port 10000.
  - a new Google user lands in the app (create workspace), not back on sign-in;
  - cancelling shows a clear error, and the provider's text is not echoed;
  - unsafe `?next=` values (`//evil`, `https://evil`, `/\evil`) land inside the app;
  - the callback with `X-Forwarded-Host: localhost:10000` still answers with a relative `Location`, plus `no-store` and `no-referrer`;
  - a successful callback answers 200 with the continue page and an HttpOnly session cookie, and no absolute redirect;
  - a success URL on a host Appwrite does not accept fails visibly ("Unable to sign in with Google").
- `tests/e2e/api-reliability.spec.ts` (updated): the bad-callback redirect is `303` with an exact relative `Location`.

## Not verified

Real Google sign-in against real Appwrite was **not** tested here: no credentials, and no access to the Render or Appwrite dashboards. Every test above uses the emulator. After deploying, sign in once with a real Google account:

1. Start from `/workspaces/<id>/tasks` while signed out.
2. Expect to land back on that page, signed in.
3. Reload: you are still signed in.
