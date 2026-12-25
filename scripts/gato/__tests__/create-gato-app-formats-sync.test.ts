// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SUPPORTED_GATO_FORMATS as creatorFormats } from "../../../packages/create-gato-app/src/gato-format";
import { SUPPORTED_GATO_FORMATS as cliFormats } from "../../../packages/gato-cli/src/source/format";

describe("the GatoJS formats create-gato-app accepts", () => {
  it("equal the formats of the gato-cli it pins", () => {
    expect([...creatorFormats]).toEqual([...cliFormats]);
  });

  it("include gatoFormat 26 of the current gato/gato.json", () => {
    expect(creatorFormats).toContain(26);
  });
});
