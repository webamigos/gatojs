import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as runner from "../run.mts";

describe("environmentValues", () => {
  it("gives the stack an https address with local storage", () => {
    assert.equal(
      runner.environmentValues("local").APP_URL,
      "https://app.example.com",
    );
  });

  it("gives the stack an https address with s3 storage", () => {
    assert.equal(
      runner.environmentValues("s3").APP_URL,
      "https://app.example.com",
    );
  });

  it("keeps mail on the relay inside the sealed network", () => {
    const values = runner.environmentValues("local");
    assert.equal(values.MAIL_PROVIDER, "smtp");
    assert.equal(values.SMTP_HOST, "relay");
    assert.equal(values.SMTP_PORT, "1025");
  });
});
