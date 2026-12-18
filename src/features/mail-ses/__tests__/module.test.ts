// @vitest-environment node
import { describe, expect, it } from "vitest";
import mailSesModule from "../module";

describe("the mail-ses module definition", () => {
  it("has the key mail-ses with no navigation and no routes", () => {
    expect(mailSesModule).toMatchObject({
      key: "mail-ses",
      nav: [],
      routePrefixes: [],
    });
  });
});
