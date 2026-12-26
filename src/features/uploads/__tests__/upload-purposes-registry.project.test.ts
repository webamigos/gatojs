// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  listUploadPurposes,
  validateUploadPurposes,
} from "../services/upload-purposes";

describe("upload purposes of the installed modules", () => {
  it("every declared purpose key is a valid storage namespace that collides with no module key", () => {
    expect(() => validateUploadPurposes()).not.toThrow();
  });

  it("no declared purpose accepts a style sheet or a script", () => {
    const declared = listUploadPurposes().flatMap((purpose) => [
      ...purpose.mimeTypes,
      ...(purpose.textFormats ?? []).map((format) => format.mimeType),
    ]);

    expect(declared.length).toBeGreaterThan(0);
    expect(declared).not.toContain("text/css");
    expect(declared).not.toContain("text/javascript");
    expect(declared).not.toContain("application/javascript");
  });

  it("lists the shipped editor-image purpose from the registry", () => {
    expect(listUploadPurposes().map((purpose) => purpose.key)).toContain(
      "editor-image",
    );
  });
});
