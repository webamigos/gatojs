import { describe, expect, it } from "vitest";
import { defaultResource } from "../services/default-resource";
import { desktopAppAt } from "../services/desktop-apps";

const RESOURCE = "https://app.example.com/api/mcp";
const OTHER = "https://other.example/api/mcp";

type HandlerInput = Parameters<
  ReturnType<typeof defaultResource>["handler"]
>[0];

async function contextFor(sent: { query?: unknown; body?: unknown }) {
  const answer = await defaultResource(RESOURCE).handler(
    sent as unknown as HandlerInput,
  );
  return (answer as { context: unknown }).context;
}

describe("the resource of an OAuth request", () => {
  it.each([
    ["no parameters", undefined],
    ["other parameters", { client_id: "client-1" }],
    ["an empty resource", { resource: "" }],
    ["only empty resources", { resource: ["", ""] }],
    ["an empty list", { resource: [] }],
  ])("is the one of this app with %s", async (_label, parameters) => {
    expect(await contextFor({ query: parameters, body: parameters })).toEqual({
      query: { resource: "https://app.example.com/api/mcp" },
      body: { resource: "https://app.example.com/api/mcp" },
    });
  });

  it.each([
    ["one", { resource: OTHER }],
    ["one next to an empty one", { resource: ["", OTHER] }],
    ["something that is not text", { resource: null }],
  ])("stays as sent when it names %s", async (_label, parameters) => {
    expect(await contextFor({ query: parameters, body: parameters })).toEqual(
      {},
    );
  });

  it("is looked up apart in the address and in the body", async () => {
    expect(await contextFor({ query: { resource: OTHER } })).toEqual({
      body: { resource: "https://app.example.com/api/mcp" },
    });
  });
});

describe("the address of a desktop app", () => {
  it.each([
    ["cursor://anysphere.cursor-mcp/oauth/callback", "Cursor"],
    ["cursor://anysphere.cursor-mcp/oauth/callback/", null],
    ["CURSOR://anysphere.cursor-mcp/oauth/callback", null],
    ["", null],
    [undefined, null],
  ])("%j belongs to %j", (address, app) => {
    expect(desktopAppAt(address)).toBe(app);
  });
});
