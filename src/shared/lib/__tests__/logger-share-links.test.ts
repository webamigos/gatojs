// @vitest-environment node
import { describe, expect, it } from "vitest";
import { redactLogEntry } from "@/shared/lib/logger";

const TOKEN =
  "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_x3LmN8pVt2YbHs5DfGjK1aZcXe9RuTiOqWl";
const LINK = `https://app.example.test/shared/quotes/${TOKEN}`;
const CLEAN_LINK = "https://app.example.test/shared/quotes/[REDACTED]";

describe("the address of a share link in a log entry", () => {
  it("is cleaned in the message", () => {
    expect(redactLogEntry(`opening ${LINK}`, undefined)).toEqual({
      message: `opening ${CLEAN_LINK}`,
      attributes: undefined,
    });
  });

  it("is cleaned in an attribute and in a nested object", () => {
    expect(
      redactLogEntry("opening", {
        url: LINK,
        request: { headers: { referer: LINK } },
      }),
    ).toEqual({
      message: "opening",
      attributes: {
        url: CLEAN_LINK,
        request: { headers: { referer: CLEAN_LINK } },
      },
    });
  });

  it("is cleaned in the message, the stack and the cause of an error", () => {
    const error = new Error(`No answer from ${LINK} in time`, {
      cause: new Error(`Refused by ${LINK} today`),
    });

    const { attributes } = redactLogEntry("failed", { err: error });

    const logged = attributes!.err as Error;
    expect(logged.message).toBe(`No answer from ${CLEAN_LINK} in time`);
    expect(logged.stack).toContain(`No answer from ${CLEAN_LINK} in time`);
    expect(logged.stack).not.toContain(TOKEN);
    expect((logged.cause as Error).message).toBe(
      `Refused by ${CLEAN_LINK} today`,
    );
    expect((logged.cause as Error).stack).not.toContain(TOKEN);
  });
});
