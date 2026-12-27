// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SHIPPED_TEMPLATES } from "../../../src/features/jobs/worker/__tests__/mail-templates-fixture";
import { emailTemplates } from "../../lib/architecture/email-message-keys";

const root = path.resolve(import.meta.dirname, "../../..");

function shippedSources() {
  return readdirSync(path.join(root, "src"), {
    recursive: true,
    encoding: "utf8",
  })
    .map((file) => `src/${file.split(path.sep).join("/")}`)
    .filter((file) => file.endsWith(".tsx") && !file.includes("/__tests__/"))
    .map((file) => ({
      path: file,
      source: readFileSync(path.join(root, file), "utf8"),
    }));
}

describe("the mails rendered in the worker bundle test", () => {
  it("are all the mails GatoJS ships", () => {
    const { templates, withoutId } = emailTemplates(shippedSources());

    expect(withoutId).toStrictEqual([]);
    expect(
      SHIPPED_TEMPLATES.map(({ id, file }) => ({ id, file })).sort((a, b) =>
        a.file.localeCompare(b.file),
      ),
    ).toStrictEqual(
      templates
        .map(({ id, path: file }) => ({ id, file }))
        .sort((a, b) => a.file.localeCompare(b.file)),
    );
  });
});
