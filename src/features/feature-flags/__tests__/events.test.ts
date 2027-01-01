import { describe, expect, it } from "vitest";
import { events } from "../events";

const ORGANIZATION_ID = "0190a000-0000-7000-8000-000000000001";
const changed = events["feature-flags.changed"];

describe("feature-flags.changed", () => {
  it.each([
    {
      key: "projects.ai-summary",
      targetOrganizationId: null,
      previous: "default",
      next: "on",
    },
    {
      key: "projects.ai-summary",
      targetOrganizationId: null,
      previous: "on",
      next: "off-for-everybody",
    },
    {
      key: "projects.ai-summary",
      targetOrganizationId: ORGANIZATION_ID,
      previous: "on",
      next: "off",
    },
    {
      key: "projects.ai-summary",
      targetOrganizationId: null,
      previous: "off-for-everybody",
      next: "removed",
    },
  ])("accepts $previous to $next and strips the note", (payload) => {
    expect(changed.parse({ ...payload, note: "costs too much" })).toEqual(
      payload,
    );
  });

  it.each([
    ["no target", { key: "projects.ai-summary", previous: "on", next: "off" }],
    [
      "a word that no command knows",
      {
        key: "projects.ai-summary",
        targetOrganizationId: null,
        previous: "on",
        next: "maybe",
      },
    ],
    [
      "a boolean",
      {
        key: "projects.ai-summary",
        targetOrganizationId: ORGANIZATION_ID,
        previous: false,
        next: true,
      },
    ],
    ["no key", { targetOrganizationId: null, previous: "on", next: "default" }],
  ])("refuses %s", (_name, payload) => {
    expect(changed.safeParse(payload).success).toBe(false);
  });
});
