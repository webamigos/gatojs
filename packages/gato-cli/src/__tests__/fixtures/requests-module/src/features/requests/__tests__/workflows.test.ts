import { describe, expect, it } from "vitest";
import en from "../i18n/en.json";
import pl from "../i18n/pl.json";
import { requestWorkflow } from "../request-workflow";
import { workflows } from "../workflows";

const ID = "0190a000-0000-7000-8000-000000000001";

describe("the registration of the workflow of requests", () => {
  it("has the workflow with its event and a text for its kind", () => {
    expect(workflows).toHaveLength(1);
    expect(workflows[0]?.workflow).toBe(requestWorkflow);
    expect(workflows[0]).toMatchObject({
      labelKey: "request",
      event: "requests.request-transitioned",
    });
    expect(en).toMatchObject({ request: "Request" });
    expect(pl).toMatchObject({ request: "Wniosek" });
  });

  it("describes a request by its number and links to its page", () => {
    expect(
      workflows[0]?.describe({
        id: ID,
        organizationId: "0190a000-0000-7000-8000-00000000000a",
        number: "REQ/1/03/2027",
        title: "Salary of Jan Kowalski",
      } as never),
    ).toEqual({
      label: "REQ/1/03/2027",
      href: "/requests/0190a000-0000-7000-8000-000000000001",
    });
  });
});
