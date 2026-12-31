import { fc, test } from "@fast-check/vitest";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { defineFlag } from "../define-flag";

vi.mock("@/shared/lib/prisma", () => {
  throw new Error("a definition must not load the database client");
});

const summary = {
  key: "projects.ai-summary",
  label: { en: "AI summary", pl: "Podsumowanie AI" },
  default: false,
  removeBy: "2027-06-30",
} as const;

const withoutEnd = {
  key: "projects.ai-summary",
  label: { en: "AI summary" },
  default: false,
} as const;

function withKey(key: string) {
  return defineFlag({ ...withoutEnd, key, removeBy: "2027-06-30" });
}

function withRemoveBy(removeBy: string) {
  return defineFlag({ ...withoutEnd, removeBy });
}

function withPermanent(permanent: string) {
  return defineFlag({ ...withoutEnd, permanent });
}

describe("a definition of a flag", () => {
  it("is the same definition, frozen", () => {
    const flag = defineFlag(summary);

    expect(flag).toEqual({
      key: "projects.ai-summary",
      label: { en: "AI summary", pl: "Podsumowanie AI" },
      default: false,
      removeBy: "2027-06-30",
    });
    expect(Object.isFrozen(flag)).toBe(true);
  });

  it("keeps the reason of a flag that stays", () => {
    expect(
      defineFlag({
        ...withoutEnd,
        default: true,
        permanent: "Emergency stop",
      }),
    ).toEqual({
      key: "projects.ai-summary",
      label: { en: "AI summary" },
      default: true,
      permanent: "Emergency stop",
    });
  });

  it("keeps the key as a literal type", () => {
    expectTypeOf(
      defineFlag(summary).key,
    ).toEqualTypeOf<"projects.ai-summary">();
  });
});

describe("the key of a flag", () => {
  it.each([
    "AiSummary",
    "projects",
    "projects.",
    ".ai-summary",
    "projects.AiSummary",
    "Projects.ai-summary",
    "projects.ai summary",
    "projects..ai-summary",
  ])("is refused when it is %s, and the error names it", (key) => {
    expect(() => withKey(key)).toThrow(key);
  });

  it("is refused when it is empty", () => {
    expect(() => withKey("")).toThrow();
  });

  it("is refused when a new line follows it", () => {
    expect(() => withKey("projects.ai-summary\n")).toThrow();
  });

  test.prop([
    fc.stringMatching(/^[a-z][a-z0-9]{0,8}(?:-[a-z0-9]{1,8}){0,2}$/),
    fc.stringMatching(/^[a-z][a-z0-9]{0,8}(?:-[a-z0-9]{1,8}){0,2}$/),
  ])("may be any two parts in kebab-case", (feature, name) => {
    expect(withKey(`${feature}.${name}`).key).toBe(`${feature}.${name}`);
  });

  test.prop([fc.string().filter((text) => !text.includes("."))])(
    "is refused without a dot",
    (key) => {
      expect(() => withKey(key)).toThrow();
    },
  );
});

describe("the end of a flag", () => {
  it.each([
    "2027-02-30",
    "2027-02-29",
    "2027-13-01",
    "2027-06-31",
    "2027-00-10",
    "2027-6-3",
    "2027-06-30T00:00:00.000Z",
    "30.06.2027",
    "soon",
    "",
  ])("is refused when removeBy is %j", (removeBy) => {
    expect(() => withRemoveBy(removeBy)).toThrow();
  });

  it("names removeBy and the flag when the day is wrong", () => {
    const define = () => withRemoveBy("2027-02-30");

    expect(define).toThrow(
      expect.objectContaining({ name: "FeatureFlagError" }),
    );
    expect(define).toThrow("removeBy");
    expect(define).toThrow("projects.ai-summary");
  });

  it("names permanent and the flag when the reason to stay is empty", () => {
    const define = () => withPermanent(" ");

    expect(define).toThrow(
      expect.objectContaining({ name: "FeatureFlagError" }),
    );
    expect(define).toThrow("permanent");
    expect(define).toThrow("projects.ai-summary");
  });

  it("may be 29 February of a leap year", () => {
    expect(withRemoveBy("2028-02-29")).toMatchObject({
      removeBy: "2028-02-29",
    });
  });

  it("may be in the past, so an old flag does not break the app", () => {
    expect(withRemoveBy("2020-01-01")).toMatchObject({
      removeBy: "2020-01-01",
    });
  });

  it.each([" ", "", "\n\t"])(
    "is refused when the reason to stay is %j",
    (permanent) => {
      expect(() => withPermanent(permanent)).toThrow();
    },
  );

  it("is required at run time, for a caller without types", () => {
    const define = () =>
      // @ts-expect-error a flag needs removeBy or permanent
      defineFlag(withoutEnd);

    expect(define).toThrow(
      expect.objectContaining({ name: "FeatureFlagError" }),
    );
    expect(define).toThrow("projects.ai-summary");
  });

  it("is required at compile time", () => {
    expectTypeOf(() =>
      // @ts-expect-error a flag needs removeBy or permanent
      defineFlag(withoutEnd),
    ).toBeFunction();
  });
});
