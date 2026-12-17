import { describe, expect, it } from "vitest";
import { mailModules } from "../mail-modules.js";
import type { MailAnswer } from "../questions.js";

const BOTH = ["mail-resend", "mail-ses"];
const RESEND: MailAnswer = { provider: "resend", apiKey: "re_1" };
const SES: MailAnswer = { provider: "ses", region: "eu-west-1" };

describe("mailModules", () => {
  it("resend needs mail-resend", () => {
    expect(mailModules(RESEND, BOTH)).toStrictEqual(["mail-resend"]);
  });

  it("ses needs mail-ses", () => {
    expect(mailModules(SES, BOTH)).toStrictEqual(["mail-ses"]);
  });

  it.each([
    [{ provider: "smtp", localMailpit: true } as MailAnswer],
    [
      {
        provider: "smtp",
        localMailpit: false,
        host: "smtp.example.com",
        port: 587,
        user: null,
        pass: null,
      } as MailAnswer,
    ],
    [{ provider: "console" } as MailAnswer],
  ])("%j needs no module", (mail) => {
    expect(mailModules(mail, BOTH)).toStrictEqual([]);
  });

  it("resend on a source without mail-resend needs nothing, Resend is still in that core", () => {
    expect(mailModules(RESEND, [])).toStrictEqual([]);
    expect(mailModules(RESEND, ["mail-ses", "jobs"])).toStrictEqual([]);
  });

  it("ses on a source without mail-ses throws", () => {
    expect(() => mailModules(SES, [])).toThrow(
      new Error("--mail-provider ses needs GatoJS with the mail-ses module"),
    );
    expect(() => mailModules(SES, ["mail-resend", "jobs"])).toThrow(
      "--mail-provider ses needs GatoJS with the mail-ses module",
    );
  });

  it("an unrelated module list does not leak into the result", () => {
    expect(
      mailModules(RESEND, ["jobs", "mail-resend", "uploads"]),
    ).toStrictEqual(["mail-resend"]);
  });
});
