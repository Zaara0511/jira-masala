import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

describe("README", () => {
  it("ends by saying the project is not affiliated with Atlassian", () => {
    const text = fs.readFileSync(path.join(__dirname, "../../README.md"), "utf8").trimEnd();
    expect(text.endsWith("Not affiliated with Atlassian.")).toBe(true);
  });
});
