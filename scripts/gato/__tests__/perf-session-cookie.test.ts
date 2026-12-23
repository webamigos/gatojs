import { describe, expect, it } from "vitest";
import { withoutSessionCache } from "../perf/session-cookie";

describe("withoutSessionCache", () => {
  it.each([
    [
      "a plain cookie",
      "better-auth.session_token=abc.def; better-auth.session_data=cached; NEXT_LOCALE=en",
      "better-auth.session_token=abc.def; NEXT_LOCALE=en",
    ],
    [
      "a secure cookie",
      "__Secure-better-auth.session_data=cached; __Secure-better-auth.session_token=abc.def",
      "__Secure-better-auth.session_token=abc.def",
    ],
    [
      "a cookie split in parts",
      "better-auth.session_data.0=first; better-auth.session_data.1=second; better-auth.session_token=abc.def",
      "better-auth.session_token=abc.def",
    ],
    [
      "values with an equals sign",
      "better-auth.session_token=abc%3D=; better-auth.session_data=e30=",
      "better-auth.session_token=abc%3D=",
    ],
  ])(
    "removes the session cache and keeps the sign-in: %s",
    (_case, cookies, expected) => {
      expect(withoutSessionCache(cookies)).toBe(expected);
    },
  );
});
