import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { buildSyntheticUser } from "../synthetic-user";

const ID = "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b";
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const input = {
  coreFields: {
    name: "Ada",
    email: "ada@example.com",
    emailVerified: false,
    image: null,
    createdAt: new Date("2026-03-04T05:06:07.089Z"),
    updatedAt: new Date("2026-03-04T05:06:07.089Z"),
  },
  additionalFields: {},
  id: ID,
  twoFactorOn: false,
};

describe("the user built for a sign-up answer", () => {
  it("has the defaults of a new user with two-factor off", () => {
    expect(buildSyntheticUser(input)).toStrictEqual({
      name: "Ada",
      email: "ada@example.com",
      emailVerified: false,
      image: null,
      createdAt: new Date("2026-03-04T05:06:07.089Z"),
      updatedAt: new Date("2026-03-04T05:06:07.089Z"),
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
    });
  });

  it("also has twoFactorEnabled false with two-factor on", () => {
    expect(buildSyntheticUser({ ...input, twoFactorOn: true })).toStrictEqual({
      name: "Ada",
      email: "ada@example.com",
      emailVerified: false,
      image: null,
      createdAt: new Date("2026-03-04T05:06:07.089Z"),
      updatedAt: new Date("2026-03-04T05:06:07.089Z"),
      role: "user",
      banned: false,
      banReason: null,
      banExpires: null,
      twoFactorEnabled: false,
      id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
    });
  });

  it("lists the fields in the order of the sign-up answer with two-factor off", () => {
    expect(Object.keys(buildSyntheticUser(input))).toEqual([
      "name",
      "email",
      "emailVerified",
      "image",
      "createdAt",
      "updatedAt",
      "role",
      "banned",
      "banReason",
      "banExpires",
      "id",
    ]);
  });

  it("lists the fields in the order of the sign-up answer with two-factor on", () => {
    expect(
      Object.keys(buildSyntheticUser({ ...input, twoFactorOn: true })),
    ).toEqual([
      "name",
      "email",
      "emailVerified",
      "image",
      "createdAt",
      "updatedAt",
      "role",
      "banned",
      "banReason",
      "banExpires",
      "twoFactorEnabled",
      "id",
    ]);
  });

  it("keeps the image", () => {
    expect(
      buildSyntheticUser({
        ...input,
        coreFields: {
          ...input.coreFields,
          image: "https://example.com/ada.png",
        },
      }),
    ).toMatchObject({ image: "https://example.com/ada.png" });
  });

  it("passes additional fields on", () => {
    expect(
      buildSyntheticUser({
        ...input,
        additionalFields: { locale: "pl", newsletter: false, company: null },
      }),
    ).toMatchObject({
      name: "Ada",
      locale: "pl",
      newsletter: false,
      company: null,
      role: "user",
      id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
    });
  });

  it("keeps its own role and id next to additional fields of the same name", () => {
    expect(
      buildSyntheticUser({
        ...input,
        additionalFields: {
          role: "admin",
          id: "99999999-9999-4999-8999-999999999999",
        },
      }),
    ).toMatchObject({
      role: "user",
      id: "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b",
    });
  });
});

describe("the id of the user built for a sign-up answer", () => {
  test.prop([fc.uuid({ version: 4 })])("keeps a UUID v4", (id) => {
    expect(buildSyntheticUser({ ...input, id }).id).toBe(id);
  });

  test.prop([fc.string()])("is a UUID v4 for any other text", (id) => {
    expect(buildSyntheticUser({ ...input, id }).id).toMatch(UUID_V4);
  });

  it.each([
    ["an empty text", ""],
    ["32 letters and digits", "aB3dEfG7hJkLmN9pQrStUvWxYz012345"],
    ["a UUID without dashes", "3f2b8c1e5a4d4e6f9b7a1c2d3e4f5a6b"],
    ["a UUID with a prefix", "u3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b"],
    ["a UUID with a suffix", "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b0"],
    ["a UUID with a line break", "3f2b8c1e-5a4d-4e6f-9b7a-1c2d3e4f5a6b\n"],
  ])("is a UUID v4 for %s", (_label, id) => {
    expect(buildSyntheticUser({ ...input, id }).id).toMatch(UUID_V4);
  });

  it("is a new one on every call that replaces it", () => {
    const first = buildSyntheticUser({ ...input, id: "short" }).id;
    const second = buildSyntheticUser({ ...input, id: "short" }).id;

    expect(first).toMatch(UUID_V4);
    expect(second).toMatch(UUID_V4);
    expect(first).not.toBe(second);
  });
});
