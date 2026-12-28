import { describe, expect, it } from "vitest";
import { defineArchive } from "../define-archive";

const withoutReason = {
  key: "requests.request",
  model: "Invitation" as never,
};

const withReason = (reason: string) => ({
  ...withoutReason,
  reason: reason as never,
});

describe("defineArchive", () => {
  it("gives back the key and the model", () => {
    expect(defineArchive(withoutReason)).toMatchObject({
      key: "requests.request",
      model: "Invitation",
    });
  });

  it("cannot be changed later", () => {
    expect(Object.isFrozen(defineArchive(withoutReason))).toBe(true);
  });

  it.each(["request", "", "requests.", ".request", "requests.a.b"])(
    "refuses the key %j",
    (key) => {
      expect(() => defineArchive({ ...withoutReason, key })).toThrow(
        new Error(`archive ${key}: the key must look like <module>.<name>`),
      );
    },
  );

  it.each(["required", "optional"])(
    "refuses a reason that is %s when the model has no column for it",
    (reason) => {
      expect(() => defineArchive(withReason(reason))).toThrow(
        new Error(
          "archive requests.request: reason needs a nullable text column archiveReason on Invitation",
        ),
      );
    },
  );

  it("refuses a reason for a model that the client does not have", () => {
    expect(() =>
      defineArchive({
        key: "requests.request",
        model: "Contract" as never,
        reason: "optional" as never,
      }),
    ).toThrow(
      new Error(
        "archive requests.request: reason needs a nullable text column archiveReason on Contract",
      ),
    );
  });
});
