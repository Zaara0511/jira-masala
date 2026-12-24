/**
 * Serves the in-memory Appwrite emulator over HTTP for the Playwright suite.
 * Started by playwright.config.ts; resettable via POST /v1/__emulator/reset.
 */
import http from "node:http";

import { AppwriteEmulator } from "../emulator/appwrite-emulator";
import { missingSchemaFor, parseFeatures } from "../emulator/feature-schema";

const port = Number(process.env.EMULATOR_PORT ?? 4010);
const emulator = new AppwriteEmulator();
// Optional features that are off have no collections or attributes (EMULATOR_FEATURES=all|none|a,b).
emulator.defaultMissingSchema = missingSchemaFor(parseFeatures(process.env.EMULATOR_FEATURES));
emulator.reset();

const server = http.createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(", "));
    }

    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : body,
    });

    const response = await emulator.handle(request);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    res.statusCode = 500;
    res.end(String(error));
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Appwrite emulator listening on http://127.0.0.1:${port}`);
});
