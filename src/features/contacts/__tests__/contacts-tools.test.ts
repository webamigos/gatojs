import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));

import {
  acceptsInput,
  generatedTool,
} from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import { mcpTools } from "../mcp-tools";

const LISTS = ["contacts.search-companies", "contacts.list-follow-ups"];

describe("the tools of contacts", () => {
  it("are these four, and each needs contacts.view", () => {
    expect(
      Object.entries(mcpTools.tools).map(([key, { permission }]) => [
        key,
        permission,
      ]),
    ).toEqual([
      ["contacts.search-companies", "contacts.view"],
      ["contacts.get-company", "contacts.view"],
      ["contacts.get-person", "contacts.view"],
      ["contacts.list-follow-ups", "contacts.view"],
    ]);
  });
});

describe.each(LISTS)("the input of %s", (key) => {
  it("is the first 50 when nothing is said", () => {
    expect(generatedTool(key).input.parse({})).toEqual({
      limit: 50,
      offset: 0,
    });
  });

  it.each([{ limit: 1 }, { limit: 100 }, { offset: 10_000 }])(
    "accepts %j",
    (input) => {
      expect(acceptsInput(key, input)).toBe(true);
    },
  );

  it.each([
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "10" },
    { offset: -1 },
    { offset: 10_001 },
  ])("refuses %j", (input) => {
    expect(acceptsInput(key, input)).toBe(false);
  });
});

describe("the text to search companies for", () => {
  it("is trimmed", () => {
    expect(
      generatedTool("contacts.search-companies").input.parse({
        search: "  acm ",
      }),
    ).toEqual({ search: "acm", limit: 50, offset: 0 });
  });

  it("has from 1 to 200 characters", () => {
    const accepts = (search: unknown) =>
      acceptsInput("contacts.search-companies", { search });

    expect(accepts("a".repeat(200))).toBe(true);
    expect(accepts("a".repeat(201))).toBe(false);
    expect(accepts("")).toBe(false);
    expect(accepts("   ")).toBe(false);
    expect(accepts(7)).toBe(false);
  });
});

describe("the filters of follow-ups", () => {
  it.each([
    { state: "overdue" },
    { state: "today" },
    { state: "later" },
    { mine: true },
    { mine: false },
  ])("accept %j", (input) => {
    expect(acceptsInput("contacts.list-follow-ups", input)).toBe(true);
  });

  it.each([{ state: "closed" }, { state: "" }, { mine: "true" }])(
    "refuse %j",
    (input) => {
      expect(acceptsInput("contacts.list-follow-ups", input)).toBe(false);
    },
  );
});

describe.each(["contacts.get-company", "contacts.get-person"])(
  "the input of %s",
  (key) => {
    it("needs an id as text", () => {
      expect(acceptsInput(key, { id: "anything" })).toBe(true);
      expect(acceptsInput(key, {})).toBe(false);
      expect(acceptsInput(key, { id: 7 })).toBe(false);
      expect(acceptsInput(key, { id: null })).toBe(false);
    });
  },
);

describe("a field that the contract does not name", () => {
  const SECRET = { note: "secret", ownerId: "user-1", organizationId: "org-1" };

  it("does not leave the search for companies", () => {
    const item = { id: "c-1", name: "Acme", city: null, groupName: null };

    expect(
      generatedTool("contacts.search-companies").output.parse({
        items: [{ ...item, ...SECRET, email: "office@acme.example" }],
        hasMore: false,
        ...SECRET,
      }),
    ).toStrictEqual({ items: [item], hasMore: false });
  });

  it("does not leave the list of follow-ups", () => {
    const item = {
      id: "f-1",
      dueOn: "2027-03-05",
      customer: "Acme",
      reason: null,
      assigneeName: null,
    };

    expect(
      generatedTool("contacts.list-follow-ups").output.parse({
        items: [{ ...item, ...SECRET, phone: "555100" }],
        hasMore: true,
      }),
    ).toStrictEqual({ items: [item], hasMore: true });
  });

  it("does not leave a company or its people", () => {
    const person = { id: "p-1", name: "Anna Nowak", jobTitle: null };
    const company = {
      id: "c-1",
      name: "Acme",
      number: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      email: null,
      phone: null,
      website: null,
      groupName: null,
      ownerName: null,
    };

    expect(
      generatedTool("contacts.get-company").output.parse({
        company: {
          ...company,
          ...SECRET,
          people: [{ ...person, ...SECRET, email: "anna@acme.example" }],
        },
      }),
    ).toStrictEqual({ company: { ...company, people: [person] } });
  });

  it("does not leave a person or the companies", () => {
    const company = { id: "c-1", name: "Acme", jobTitle: "Buyer" };
    const person = {
      id: "p-1",
      name: "Anna Nowak",
      email: null,
      phone: null,
    };

    expect(
      generatedTool("contacts.get-person").output.parse({
        person: {
          ...person,
          ...SECRET,
          street: "Lipowa 5",
          companies: [{ ...company, ...SECRET, isPrimary: true }],
        },
      }),
    ).toStrictEqual({ person: { ...person, companies: [company] } });
  });
});
