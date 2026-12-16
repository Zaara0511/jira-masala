import { describe, expect, it } from "vitest";

import { imageFieldForSubmit } from "@/lib/image-field";

const URL_ = "https://cloud.appwrite.io/v1/storage/buckets/images/files/abc/view?project=p";

describe("Icon regression: what the edit forms send for the image", () => {
  it("omits the field when the icon is unchanged (rename keeps the icon)", () => {
    expect(imageFieldForSubmit(URL_, URL_)).toBeUndefined();
  });

  it("sends '' when the user pressed Remove Image", () => {
    expect(imageFieldForSubmit(null, URL_)).toBe("");
  });

  it("sends the File when the user picked a new image", () => {
    const file = new File([new Uint8Array([1])], "icon.png", { type: "image/png" });
    expect(imageFieldForSubmit(file, URL_)).toBe(file);
  });

  it("sends nothing when there was no icon and none was added", () => {
    expect(imageFieldForSubmit("", "")).toBeUndefined();
    expect(imageFieldForSubmit(null, "")).toBeUndefined();
    expect(imageFieldForSubmit(undefined, undefined)).toBeUndefined();
  });
});
