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

  it("lists the shipped editor-image purpose from the registry", () => {
    expect(listUploadPurposes().map((purpose) => purpose.key)).toContain(
      "editor-image",
    );
  });
});
