import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { hasOAuthRequest } from "../oauth-continuation";

describe("hasOAuthRequest", () => {
  it.each([
    ["both parameters", "?client_id=client-1&sig=s-1"],
    ["the other order", "?sig=s-1&client_id=client-1"],
    ["no leading question mark", "client_id=client-1&sig=s-1"],
    [
      "repeated and unknown parameters around them",
      "?ba_param=client_id&client_id=client-1&ba_param=scope&scope=files%3Aread&sig=a%2Bb%2Fc%3D&next=%2Finvoices",
    ],
  ])("sees a request with %s", (_case, search) => {
    expect(hasOAuthRequest(search)).toBe(true);
  });

  it.each([
    ["an empty query", ""],
    ["a lone question mark", "?"],
    ["only the signature", "?sig=s-1&ba_param=a"],
    ["only the client", "?client_id=client-1&ba_param=a"],
    ["only next", "?next=%2Finvoices"],
    [
      "both names inside the value of next",
      "?next=%2Finvoices%3Fsig%3Ds-1%26client_id%3Dclient-1",
    ],
    ["names that only end the same", "?x_sig=s-1&my_client_id=client-1"],
    ["names that only start the same", "?signature=s-1&client_id_hint=c"],
    ["both names as values", "?ba_param=sig&ba_param=client_id"],
    ["names in another case", "?SIG=s-1&CLIENT_ID=client-1"],
  ])("sees no request in %s", (_case, search) => {
    expect(hasOAuthRequest(search)).toBe(false);
  });

  const otherParameters = fc.array(
    fc.stringMatching(/^x_[a-z]{1,8}=([A-Za-z0-9.-]|%3A|%26|%20){0,8}$/),
    { minLength: 1, maxLength: 4 },
  );

  test.prop([otherParameters, otherParameters])(
    "other parameters never hide a request",
    (before, after) => {
      expect(
        hasOAuthRequest(
          `?${before.join("&")}&sig=s-1&${after.join("&")}&client_id=client-1`,
        ),
      ).toBe(true);
    },
  );

  test.prop([otherParameters])(
    "other parameters never make a request",
    (parameters) => {
      expect(hasOAuthRequest(`?${parameters.join("&")}&sig=s-1`)).toBe(false);
    },
  );
});
