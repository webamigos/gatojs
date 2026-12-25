// @vitest-environment node
import { describe, expect, it } from "vitest";
import { redactLogEntry } from "@/shared/lib/logger";

const SIGNATURE = "ab12".repeat(16);
const TOKEN = "eyJrIjoiYSJ9.Zm9v-YmFy_YmF6";
const LOCAL_LINK = `https://app.example.test/api/storage/links/${TOKEN}`;
const S3_LINK = `https://bucket.example.test/a.csv?X-Amz-Credential=test-access-key%2F20261225&X-Amz-Expires=900&X-Amz-Security-Token=test-session&X-Amz-Signature=${SIGNATURE}`;

const CLEAN_LOCAL_LINK =
  "https://app.example.test/api/storage/links/[REDACTED]";
const CLEAN_S3_LINK =
  "https://bucket.example.test/a.csv?X-Amz-Credential=[REDACTED]&X-Amz-Expires=900&X-Amz-Security-Token=[REDACTED]&X-Amz-Signature=[REDACTED]";

describe.each([
  ["the local storage", LOCAL_LINK, CLEAN_LOCAL_LINK, TOKEN],
  ["S3", S3_LINK, CLEAN_S3_LINK, SIGNATURE],
])("a link of %s in a log entry", (_label, link, clean, secret) => {
  it("is cleaned in the message", () => {
    expect(redactLogEntry(`calling ${link}`, undefined)).toEqual({
      message: `calling ${clean}`,
      attributes: undefined,
    });
  });

  it("is cleaned in an attribute and in a nested object", () => {
    expect(
      redactLogEntry("calling", { url: link, call: { input: { link } } }),
    ).toEqual({
      message: "calling",
      attributes: { url: clean, call: { input: { link: clean } } },
    });
  });

  it("is cleaned in the message, the stack and the cause of an error", () => {
    const error = new Error(`No answer from ${link} in time`, {
      cause: new Error(`Refused by ${link} today`),
    });

    const { attributes } = redactLogEntry("failed", { err: error });

    const logged = attributes!.err as Error;
    expect(logged.message).toBe(`No answer from ${clean} in time`);
    expect(logged.stack).toContain(`No answer from ${clean} in time`);
    expect(logged.stack).not.toContain(secret);
    expect((logged.cause as Error).message).toBe(`Refused by ${clean} today`);
    expect((logged.cause as Error).stack).not.toContain(secret);
  });
});
