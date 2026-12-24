/**
 * In-memory Appwrite emulator used by the API tests (via a stubbed `fetch`)
 * and by the Playwright E2E suite (via a small HTTP server).
 *
 * It implements only the REST endpoints that node-appwrite@14 calls from this
 * app, and mimics the Appwrite behaviours that the QA defects depend on:
 *   - 404 `document_not_found` / 409 `document_already_exists` errors
 *   - default page size of 25 when no `limit()` query is given
 *   - `equal` with an array = IN, `search` = word-prefix full-text match
 *   - at most 100 values per query, custom document ID validation
 *   - datetime attributes normalised to `YYYY-MM-DDTHH:mm:ss.sss+00:00`
 *
 * It is NOT a full Appwrite implementation. Permissions are modelled at the
 * collection level only, as the app is configured (F2): database and storage
 * calls need the server API key, a user's own session is refused, and files
 * are publicly viewable. Every access check is done in the API layer, which
 * is what these tests exercise.
 */

export type Doc = Record<string, unknown> & {
  $id: string;
  $createdAt: string;
  $updatedAt: string;
  $collectionId: string;
  $databaseId: string;
  $permissions: string[];
};

export interface EmulatorUser {
  $id: string;
  name: string;
  email: string;
  password: string;
  $createdAt: string;
  $updatedAt: string;
}

export interface EmulatorFile {
  $id: string;
  bucketId: string;
  name: string;
  mimeType: string;
  sizeOriginal: number;
  bytes: Uint8Array;
}

import type { MissingSchema } from "./feature-schema";

const DATETIME_ATTRIBUTES = new Set(["dueDate", "startDate", "endDate", "completedAt"]);
const DEFAULT_LIMIT = 25;
const MAX_QUERY_VALUES = 100;
const CUSTOM_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

class EmulatorError extends Error {
  constructor(
    public code: number,
    public type: string,
    message: string,
  ) {
    super(message);
  }
}

const isoAppwrite = (d: Date) => d.toISOString().replace("Z", "+00:00");

let idCounter = 0;
const uniqueId = () => {
  idCounter += 1;
  return (
    Date.now().toString(16) + idCounter.toString(16).padStart(6, "0")
  ).slice(-20);
};

interface ParsedQuery {
  method: string;
  attribute?: string;
  values?: unknown[];
}

const parseQueries = (raw: unknown): ParsedQuery[] => {
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.map((q) => {
    try {
      return JSON.parse(String(q)) as ParsedQuery;
    } catch {
      throw new EmulatorError(400, "general_query_invalid", `Invalid query: ${q}`);
    }
  });
};

const compare = (a: unknown, b: unknown) => {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a) < String(b) ? -1 : 1;
};

const normaliseForCompare = (attribute: string, value: unknown) => {
  if ((DATETIME_ATTRIBUTES.has(attribute) || attribute.startsWith("$") && attribute.endsWith("At")) && typeof value === "string") {
    const t = Date.parse(value);
    return Number.isNaN(t) ? value : t;
  }
  return value;
};

const matches = (doc: Doc, q: ParsedQuery): boolean => {
  const attr = q.attribute ?? "";
  const raw = doc[attr];
  const value = normaliseForCompare(attr, raw);
  const values = (q.values ?? []).map((v) => normaliseForCompare(attr, v));

  switch (q.method) {
    case "equal":
      return values.some((v) => compare(value, v) === 0);
    case "notEqual":
      // SQL semantics, as in Appwrite: a NULL attribute never matches `!=`.
      if (raw === undefined || raw === null) return false;
      return values.every((v) => compare(value, v) !== 0);
    case "or":
      return (q.values as ParsedQuery[]).some((sub) => matches(doc, sub));
    case "and":
      return (q.values as ParsedQuery[]).every((sub) => matches(doc, sub));
    case "lessThan":
      return value !== undefined && value !== null && compare(value, values[0]) < 0;
    case "lessThanEqual":
      return value !== undefined && value !== null && compare(value, values[0]) <= 0;
    case "greaterThan":
      return value !== undefined && value !== null && compare(value, values[0]) > 0;
    case "greaterThanEqual":
      return value !== undefined && value !== null && compare(value, values[0]) >= 0;
    case "isNull":
      return raw === undefined || raw === null;
    case "isNotNull":
      return raw !== undefined && raw !== null;
    case "contains":
      if (Array.isArray(raw)) return values.some((v) => raw.includes(v));
      return typeof raw === "string" && values.some((v) => raw.includes(String(v)));
    case "search": {
      // MariaDB boolean full-text search with a trailing `*`: every term must
      // prefix-match a word in the value. This mirrors Appwrite's behaviour.
      if (typeof raw !== "string") return false;
      const words = raw.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      const terms = String(q.values?.[0] ?? "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
      if (terms.length === 0) return false;
      return terms.some((t) => words.some((w) => w.startsWith(t)));
    }
    default:
      return true;
  }
};

const FILTER_METHODS = new Set([
  "equal",
  "notEqual",
  "lessThan",
  "lessThanEqual",
  "greaterThan",
  "greaterThanEqual",
  "isNull",
  "isNotNull",
  "contains",
  "search",
  "or",
  "and",
]);

/** Appwrite's query validation, applied recursively to or()/and() groups. */
const validateQuery = (q: ParsedQuery) => {
  if (q.method === "or" || q.method === "and") {
    const subs = (q.values ?? []) as ParsedQuery[];
    if (subs.length < 2) {
      throw new EmulatorError(400, "general_query_invalid", `Invalid query: ${q.method} queries require at least two queries`);
    }
    subs.forEach(validateQuery);
    return;
  }
  if ((q.values?.length ?? 0) > MAX_QUERY_VALUES) {
    throw new EmulatorError(400, "general_query_invalid", `Invalid query: Query on attribute has greater than ${MAX_QUERY_VALUES} values: ${q.attribute}`);
  }
  if (q.method === "notEqual" && (q.values?.length ?? 0) !== 1) {
    throw new EmulatorError(400, "general_query_invalid", "Invalid query: NotEqual queries require exactly one value.");
  }
};

export class AppwriteEmulator {
  collections = new Map<string, Map<string, Doc>>();
  users = new Map<string, EmulatorUser>();
  sessions = new Map<string, string>(); // secret -> userId
  tokens = new Map<string, string>(); // oauth token secret -> userId
  files = new Map<string, EmulatorFile>();
  apiKey = "test-api-key";
  /** Simulates collections and the bucket granting "All users" access (the old setup). Off by default. */
  allUsersAccess = false;
  /** Optional per-call fault injection: return an error to fail the call. */
  faults: Array<(method: string, path: string) => EmulatorError | null> = [];
  /** Requests seen, for assertions such as "the model was not called". */
  log: Array<{ method: string; path: string }> = [];
  /**
   * Simulated OAuth (createOAuth2Token). Real Appwrite only accepts success
   * and failure URLs on hosts registered as Web platforms; the same check is
   * applied here so a wrong host (e.g. localhost:10000 in production) fails
   * the way it would against the real server.
   */
  oauthAllowedHosts = new Set<string>(["localhost"]);
  oauthRequests: Array<{ provider: string; success: string; failure: string }> = [];
  /** The account that "signs in at Google"; created on demand when unset. */
  oauthUserId: string | null = null;
  /**
   * Collections and attributes of optional features that "do not exist" in
   * this database (see feature-schema.ts). Requests that touch them fail as
   * Appwrite fails: 404 collection_not_found, 400 document_invalid_structure
   * or 400 general_query_invalid. `defaultMissingSchema` survives reset().
   */
  missingSchema: MissingSchema | null = null;
  defaultMissingSchema: MissingSchema | null = null;

  reset() {
    this.missingSchema = this.defaultMissingSchema;
    this.oauthRequests = [];
    this.oauthUserId = null;
    this.oauthAllowedHosts = new Set(["localhost"]);
    this.collections.clear();
    this.users.clear();
    this.sessions.clear();
    this.tokens.clear();
    this.files.clear();
    this.faults = [];
    this.allUsersAccess = false;
    this.log = [];
  }

  // ── Seeding helpers (used directly by tests) ──────────────────────────

  createUser(input: { $id?: string; name: string; email: string; password?: string }) {
    const now = isoAppwrite(new Date());
    const user: EmulatorUser = {
      $id: input.$id ?? uniqueId(),
      name: input.name,
      email: input.email,
      password: input.password ?? "password123",
      $createdAt: now,
      $updatedAt: now,
    };
    this.users.set(user.$id, user);
    return user;
  }

  createSessionFor(userId: string) {
    const secret = `session-${userId}-${uniqueId()}`;
    this.sessions.set(secret, userId);
    return secret;
  }

  collection(id: string) {
    let c = this.collections.get(id);
    if (!c) {
      c = new Map();
      this.collections.set(id, c);
    }
    return c;
  }

  insert(collectionId: string, data: Record<string, unknown>, opts: { createdAt?: Date } = {}) {
    const c = this.collection(collectionId);
    const id = (data.$id as string | undefined) ?? uniqueId();
    if (c.has(id)) {
      throw new EmulatorError(409, "document_already_exists", "Document with the requested ID already exists.");
    }
    const created = isoAppwrite(opts.createdAt ?? new Date());
    const doc: Doc = {
      ...this.normaliseData(data),
      $id: id,
      $createdAt: created,
      $updatedAt: created,
      $collectionId: collectionId,
      $databaseId: "db",
      $permissions: [],
    };
    c.set(id, doc);
    return doc;
  }

  all(collectionId: string) {
    return Array.from(this.collection(collectionId).values());
  }

  private normaliseData(data: Record<string, unknown>) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      if (k.startsWith("$")) continue;
      if (DATETIME_ATTRIBUTES.has(k) && typeof v === "string" && v) {
        const t = Date.parse(v);
        if (Number.isNaN(t)) {
          throw new EmulatorError(400, "document_invalid_structure", `Invalid document structure: Attribute "${k}" has invalid format.`);
        }
        out[k] = isoAppwrite(new Date(t));
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  // ── HTTP handling ─────────────────────────────────────────────────────

  async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/v1/, "");
    const method = request.method.toUpperCase();
    this.log.push({ method, path });

    try {
      for (const fault of this.faults) {
        const err = fault(method, path);
        if (err) throw err;
      }
      const result = await this.route(method, path, url, request);
      if (result instanceof Response) return result;
      if (result === undefined) return new Response(null, { status: 204 });
      return Response.json(result, { status: 200 });
    } catch (error) {
      if (error instanceof EmulatorError) {
        return Response.json(
          { message: error.message, code: error.code, type: error.type, version: "emulator" },
          { status: error.code },
        );
      }
      return Response.json(
        { message: String(error), code: 500, type: "general_unknown" },
        { status: 500 },
      );
    }
  }

  private sessionUser(request: Request) {
    const secret = request.headers.get("x-appwrite-session");
    const userId = secret ? this.sessions.get(secret) : undefined;
    const user = userId ? this.users.get(userId) : undefined;
    if (!user) {
      throw new EmulatorError(401, "general_unauthorized_scope", "User (role: guests) missing scope (account)");
    }
    return { user, secret: secret! };
  }

  private requireKey(request: Request) {
    if (request.headers.get("x-appwrite-key") !== this.apiKey) {
      throw new EmulatorError(401, "general_unauthorized_scope", "Missing API key scope");
    }
  }

  private requireSessionOrKey(request: Request) {
    if (request.headers.get("x-appwrite-key") === this.apiKey) return;
    this.sessionUser(request);
  }

  /**
   * Database and storage writes, as Appwrite enforces them with the target
   * permissions (F2): collections and the bucket grant nothing to "All
   * users", so only the server API key gets through. A signed-in user's own
   * session is refused with Appwrite's `user_unauthorized`. Set
   * `allUsersAccess = true` to simulate the old, open configuration.
   */
  private requireDataAccess(request: Request) {
    if (request.headers.get("x-appwrite-key") === this.apiKey) return;
    this.sessionUser(request); // 401 for guests, as before
    if (this.allUsersAccess) return;
    throw new EmulatorError(401, "user_unauthorized", "The current user is not authorized to perform the requested action.");
  }

  private async body(request: Request): Promise<Record<string, unknown>> {
    const type = request.headers.get("content-type") ?? "";
    if (type.includes("application/json")) {
      const text = await request.text();
      return text ? JSON.parse(text) : {};
    }
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const out: Record<string, unknown> = {};
      form.forEach((value, key) => {
        out[key] = value;
      });
      return out;
    }
    return {};
  }

  private publicUser(u: EmulatorUser) {
    // Strip the password, as Appwrite does.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, ...rest } = u;
    return { ...rest, status: true, labels: [], prefs: {}, emailVerification: false };
  }

  private requireCollection(collectionId: string) {
    if (this.missingSchema?.collections.includes(collectionId)) {
      throw new EmulatorError(404, "collection_not_found", "Collection with the requested ID could not be found.");
    }
  }

  private requireAttributes(collectionId: string, data: Record<string, unknown>) {
    const missing = this.missingSchema?.attributes[collectionId] ?? [];
    const unknown = Object.keys(data).find((k) => missing.includes(k));
    if (unknown) {
      throw new EmulatorError(400, "document_invalid_structure", `Invalid document structure: Unknown attribute: "${unknown}"`);
    }
  }

  private requireQueryAttributes(collectionId: string, queries: ParsedQuery[]) {
    const missing = this.missingSchema?.attributes[collectionId] ?? [];
    if (!missing.length) return;
    const visit = (q: ParsedQuery) => {
      if (q.method === "or" || q.method === "and") return (q.values as ParsedQuery[]).forEach(visit);
      if (q.attribute && missing.includes(q.attribute)) {
        throw new EmulatorError(400, "general_query_invalid", `Invalid query: Attribute not found in schema: ${q.attribute}`);
      }
    };
    queries.forEach(visit);
  }

  private async route(method: string, path: string, url: URL, request: Request): Promise<unknown> {
    // Test-only control endpoints (used by the E2E suite).
    if (path.startsWith("/__emulator")) {
      return this.control(method, path, request);
    }

    let m: RegExpMatchArray | null;

    // ── Account ──
    if (method === "GET" && path === "/account") {
      return this.publicUser(this.sessionUser(request).user);
    }
    if (method === "POST" && path === "/account") {
      const b = await this.body(request);
      const email = String(b.email ?? "").toLowerCase();
      if (Array.from(this.users.values()).some((u) => u.email.toLowerCase() === email)) {
        throw new EmulatorError(409, "user_already_exists", "A user with the same id, email, or phone already exists in this project.");
      }
      if (String(b.password ?? "").length < 8) {
        throw new EmulatorError(400, "general_argument_invalid", "Invalid `password` param: Password must be at least 8 characters");
      }
      const id = b.userId === "unique()" || !b.userId ? uniqueId() : String(b.userId);
      return this.publicUser(this.createUser({ $id: id, name: String(b.name ?? ""), email, password: String(b.password) }));
    }
    if (method === "POST" && path === "/account/sessions/email") {
      const b = await this.body(request);
      const user = Array.from(this.users.values()).find(
        (u) => u.email.toLowerCase() === String(b.email ?? "").toLowerCase(),
      );
      if (!user || user.password !== b.password) {
        throw new EmulatorError(401, "user_invalid_credentials", "Invalid credentials. Please check the email and password.");
      }
      const secret = this.createSessionFor(user.$id);
      return { $id: uniqueId(), userId: user.$id, secret, provider: "email" };
    }
    if (method === "POST" && path === "/account/sessions/token") {
      const b = await this.body(request);
      const userId = this.tokens.get(String(b.secret ?? ""));
      if (!userId || userId !== b.userId) {
        throw new EmulatorError(401, "user_invalid_token", "Invalid token passed in the request.");
      }
      const secret = this.createSessionFor(userId);
      return { $id: uniqueId(), userId, secret, provider: "oauth2" };
    }
    if (method === "DELETE" && path === "/account/sessions/current") {
      const { secret } = this.sessionUser(request);
      this.sessions.delete(secret);
      return undefined;
    }

    // ── OAuth2 token flow (simulated provider) ──
    if (method === "GET" && (m = path.match(/^\/account\/tokens\/oauth2\/([a-z0-9]+)$/))) {
      const success = url.searchParams.get("success") ?? "";
      const failure = url.searchParams.get("failure") ?? "";
      for (const [name, value] of [["success", success], ["failure", failure]] as const) {
        let parsed: URL;
        try {
          parsed = new URL(value);
        } catch {
          throw new EmulatorError(400, "general_argument_invalid", `Invalid \`${name}\` param: URL must be absolute`);
        }
        if (!this.oauthAllowedHosts.has(parsed.hostname)) {
          throw new EmulatorError(400, "general_argument_invalid", `Invalid \`${name}\` param: URL host must be one of: ${Array.from(this.oauthAllowedHosts).join(", ")}`);
        }
      }
      this.oauthRequests.push({ provider: m[1], success, failure });
      const consent = new URL(`/v1/__emulator/oauth2/consent?id=${this.oauthRequests.length - 1}`, url.origin);
      return new Response(null, { status: 302, headers: { location: consent.toString() } });
    }

    // ── Users (admin) ──
    if ((m = path.match(/^\/users\/([^/]+)$/)) && method === "GET") {
      this.requireKey(request);
      const user = this.users.get(m[1]);
      if (!user) throw new EmulatorError(404, "user_not_found", "User with the requested ID could not be found.");
      return this.publicUser(user);
    }

    // ── Databases ──
    if ((m = path.match(/^\/databases\/([^/]+)\/collections\/([^/]+)\/documents$/))) {
      this.requireDataAccess(request);
      const collectionId = m[2];
      this.requireCollection(collectionId);
      if (method === "GET") {
        const queries = parseQueries(url.searchParams.getAll("queries[]").length
          ? url.searchParams.getAll("queries[]")
          : Array.from(url.searchParams.entries()).filter(([k]) => k.startsWith("queries[")).map(([, v]) => v));
        this.requireQueryAttributes(collectionId, queries);
        return this.list(collectionId, queries);
      }
      if (method === "POST") {
        const b = await this.body(request);
        const requested = String(b.documentId ?? "unique()");
        if (requested !== "unique()" && !CUSTOM_ID.test(requested)) {
          throw new EmulatorError(400, "general_argument_invalid", "Invalid `documentId` param: Parameter must contain at most 36 chars. Valid chars are a-z, A-Z, 0-9, period, hyphen, and underscore. Can't start with a special char");
        }
        const data = (b.data ?? {}) as Record<string, unknown>;
        this.requireAttributes(collectionId, data);
        return this.insert(collectionId, { ...data, ...(requested !== "unique()" ? { $id: requested } : {}) });
      }
    }
    if ((m = path.match(/^\/databases\/([^/]+)\/collections\/([^/]+)\/documents\/([^/]+)$/))) {
      this.requireDataAccess(request);
      const [, , collectionId, documentId] = m;
      this.requireCollection(collectionId);
      const doc = this.collection(collectionId).get(decodeURIComponent(documentId));
      if (!doc) {
        throw new EmulatorError(404, "document_not_found", "Document with the requested ID could not be found.");
      }
      if (method === "GET") return doc;
      if (method === "PATCH") {
        const b = await this.body(request);
        this.requireAttributes(collectionId, (b.data ?? {}) as Record<string, unknown>);
        const data = this.normaliseData((b.data ?? {}) as Record<string, unknown>);
        for (const [k, v] of Object.entries(data)) {
          if (v === undefined) continue;
          doc[k] = v;
        }
        doc.$updatedAt = isoAppwrite(new Date());
        return doc;
      }
      if (method === "DELETE") {
        this.collection(collectionId).delete(doc.$id);
        return undefined;
      }
    }

    // ── Storage ──
    if ((m = path.match(/^\/storage\/buckets\/([^/]+)\/files$/)) && method === "POST") {
      this.requireDataAccess(request);
      const b = await this.body(request);
      const file = b.file as File | undefined;
      if (!file) throw new EmulatorError(400, "storage_file_empty", "Empty file passed to the endpoint.");
      const id = !b.fileId || b.fileId === "unique()" ? uniqueId() : String(b.fileId);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const record: EmulatorFile = {
        $id: id,
        bucketId: m[1],
        name: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeOriginal: bytes.byteLength,
        bytes,
      };
      this.files.set(id, record);
      return { $id: id, bucketId: m[1], name: file.name, mimeType: record.mimeType, sizeOriginal: record.sizeOriginal };
    }
    if ((m = path.match(/^\/storage\/buckets\/([^/]+)\/files\/([^/]+)\/view$/)) && method === "GET") {
      const file = this.files.get(m[2]);
      if (!file) throw new EmulatorError(404, "storage_file_not_found", "The requested file could not be found.");
      return new Response(new Blob([file.bytes as BlobPart]), { status: 200, headers: { "content-type": file.mimeType } });
    }
    if ((m = path.match(/^\/storage\/buckets\/([^/]+)\/files\/([^/]+)$/)) && method === "DELETE") {
      this.requireDataAccess(request);
      if (!this.files.delete(m[2])) {
        throw new EmulatorError(404, "storage_file_not_found", "The requested file could not be found.");
      }
      return undefined;
    }

    throw new EmulatorError(404, "general_route_not_found", `Emulator has no route for ${method} ${path}`);
  }

  list(collectionId: string, queries: ParsedQuery[]) {
    let docs = this.all(collectionId);
    let limit = DEFAULT_LIMIT;
    let offset = 0;
    let cursorAfter: string | undefined;
    const orders: Array<{ attribute: string; dir: 1 | -1 }> = [];

    for (const q of queries) {
      validateQuery(q);
      if (FILTER_METHODS.has(q.method) && q.method !== "isNull" && q.method !== "isNotNull" && (q.values?.length ?? 0) === 0) {
        throw new EmulatorError(400, "general_query_invalid", `Invalid query: ${q.method} queries require at least one value.`);
      }
      if (FILTER_METHODS.has(q.method)) {
        docs = docs.filter((d) => matches(d, q));
      } else if (q.method === "limit") {
        limit = Number(q.values?.[0]);
      } else if (q.method === "offset") {
        offset = Number(q.values?.[0]);
      } else if (q.method === "cursorAfter") {
        cursorAfter = String(q.values?.[0]);
      } else if (q.method === "orderAsc" || q.method === "orderDesc") {
        orders.push({ attribute: q.attribute!, dir: q.method === "orderAsc" ? 1 : -1 });
      }
    }

    if (orders.length === 0) orders.push({ attribute: "$sequence", dir: 1 });
    const insertion = new Map(this.all(collectionId).map((d, i) => [d.$id, i]));
    docs.sort((a, b) => {
      for (const o of orders) {
        const av = o.attribute === "$sequence" ? insertion.get(a.$id) : normaliseForCompare(o.attribute, a[o.attribute]);
        const bv = o.attribute === "$sequence" ? insertion.get(b.$id) : normaliseForCompare(o.attribute, b[o.attribute]);
        const r = compare(av, bv) * o.dir;
        if (r !== 0) return r;
      }
      return (insertion.get(a.$id)! - insertion.get(b.$id)!);
    });

    const total = docs.length;
    if (cursorAfter) {
      const idx = docs.findIndex((d) => d.$id === cursorAfter);
      if (idx === -1) throw new EmulatorError(400, "document_not_found", "Cursor document not found");
      docs = docs.slice(idx + 1);
    }
    docs = docs.slice(offset, offset + limit);
    return { total, documents: docs };
  }

  private async control(method: string, path: string, request: Request) {
    const oauthMatch = path.match(/^\/__emulator\/oauth2\/(consent|approve|deny)$/);
    if (method === "GET" && oauthMatch) {
      const url = new URL(request.url);
      const id = Number(url.searchParams.get("id"));
      const pending = this.oauthRequests[id];
      if (!pending) throw new EmulatorError(404, "general_route_not_found", "Unknown OAuth request");
      if (oauthMatch[1] === "consent") {
        const html = `<!doctype html><html><head><title>Simulated ${pending.provider} sign-in</title></head><body>
<h1>Sign in with ${pending.provider}</h1>
<a href="/v1/__emulator/oauth2/approve?id=${id}">Continue</a>
<a href="/v1/__emulator/oauth2/deny?id=${id}">Cancel</a>
</body></html>`;
        return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (oauthMatch[1] === "deny") {
        const target = new URL(pending.failure);
        target.searchParams.set("error", JSON.stringify({ message: "The user cancelled the sign-in.", code: 401, type: "user_oauth2_cancelled" }));
        return new Response(null, { status: 302, headers: { location: target.toString() } });
      }
      let userId = this.oauthUserId;
      if (!userId || !this.users.has(userId)) {
        userId = this.createUser({ name: "Google User", email: `google.user.${Date.now()}@example.com` }).$id;
      }
      const secret = `oauth-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
      this.tokens.set(secret, userId);
      // Appwrite appends userId and secret to the success URL.
      const target = new URL(pending.success);
      target.searchParams.set("userId", userId);
      target.searchParams.set("secret", secret);
      return new Response(null, { status: 302, headers: { location: target.toString() } });
    }
    if (method === "POST" && path === "/__emulator/oauth-user") {
      const b = await this.body(request);
      this.oauthUserId = b.userId ? String(b.userId) : null;
      if (Array.isArray(b.allowedHosts)) this.oauthAllowedHosts = new Set(b.allowedHosts.map(String));
      return { ok: true };
    }
    if (method === "GET" && path === "/__emulator/oauth-requests") {
      return this.oauthRequests;
    }
    if (method === "POST" && path === "/__emulator/schema") {
      const b = await this.body(request);
      this.missingSchema = (b.missing ?? null) as MissingSchema | null;
      return { ok: true };
    }
    if (method === "POST" && path === "/__emulator/reset") {
      this.reset();
      return { ok: true };
    }
    if (method === "POST" && path === "/__emulator/user") {
      const b = await this.body(request);
      const user = this.createUser(b as { name: string; email: string; password?: string });
      return this.publicUser(user);
    }
    if (method === "POST" && path === "/__emulator/session") {
      const b = await this.body(request);
      return { secret: this.createSessionFor(String(b.userId)) };
    }
    if (method === "POST" && path === "/__emulator/insert") {
      const b = await this.body(request);
      return this.insert(String(b.collectionId), b.data as Record<string, unknown>, {
        createdAt: b.createdAt ? new Date(String(b.createdAt)) : undefined,
      });
    }
    if (method === "POST" && path === "/__emulator/update") {
      const b = await this.body(request);
      const doc = this.collection(String(b.collectionId)).get(String(b.documentId));
      if (!doc) throw new EmulatorError(404, "document_not_found", "Document not found");
      Object.assign(doc, this.normaliseData(b.data as Record<string, unknown>));
      return doc;
    }
    if (method === "GET" && path.startsWith("/__emulator/collection/")) {
      return this.all(path.split("/").pop()!);
    }
    if (method === "GET" && path === "/__emulator/files") {
      return Array.from(this.files.values()).map(({ bytes: _bytes, ...f }) => f);
    }
    throw new EmulatorError(404, "general_route_not_found", "Unknown emulator control route");
  }
}

export { EmulatorError };
