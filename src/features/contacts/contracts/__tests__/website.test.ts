import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readWebsite } from "../website";

describe("the address of a website", () => {
  it.each([
    ["example.com", "https://example.com"],
    ["www.example.com/shop?a=1#top", "https://www.example.com/shop?a=1#top"],
    ["example.com:8080", "https://example.com:8080"],
    ["http://example.com/a?b=1", "http://example.com/a?b=1"],
    ["https://example.com", "https://example.com"],
    ["HTTPS://Example.com", "HTTPS://Example.com"],
    ["http://example.com:8080/", "http://example.com:8080/"],
    ["żółw.pl", "https://żółw.pl"],
    ["https://medium.com/@acme", "https://medium.com/@acme"],
    ["example.com/?u=https://a.b", "https://example.com/?u=https://a.b"],
  ])("reads %s as %s", (typed, website) => {
    expect(readWebsite(typed)).toBe(website);
  });

  it.each([
    ["javascript:alert(1)"],
    ["JavaScript:alert(1)"],
    ["javascript:1"],
    ["javascript://example.com/%0aalert(1)"],
    ["data:text/html,x"],
    ["mailto:a@example.com"],
    ["ftp://example.com"],
    ["file:///etc/passwd"],
    ["https://user:pass@example.com"],
    ["https://user@example.com"],
    ["user:pass@example.com"],
    ["\\\\evil.example"],
    ["/\\evil.example"],
    ["https:\\\\evil.example"],
    ["https://example.com\\.evil.example"],
    ["exam ple.com"],
    ["https://example.com/a b"],
    ["https://exam\nple.com"],
    ["java\nscript:alert(1)"],
    ["https://example.com/a\tb"],
    ["localhost"],
    ["localhost:3000"],
    ["http://localhost"],
    ["https://"],
    ["http://?a=1"],
    ["https://:8080"],
    ["example.com:99999"],
    ["northwind"],
    [""],
  ])("refuses %j", (typed) => {
    expect(readWebsite(typed)).toBeNull();
  });

  test.prop([
    fc.constantFrom(
      "",
      "javascript:",
      "JAVASCRIPT:",
      "data:",
      "https:",
      "https://",
      "http://",
      "//",
      "\\\\",
      "user:pass@",
    ),
    fc.oneof(fc.string(), fc.domain(), fc.webUrl()),
  ])(
    "never gives anything but a web address without a person in it",
    (start, rest) => {
      const website = readWebsite(`${start}${rest}`);
      if (website === null) {
        return;
      }
      const { protocol, username, password, hostname } = new URL(website);

      expect(["http:", "https:"]).toContain(protocol);
      expect(website).toMatch(/^https?:\/\//i);
      expect(website).not.toMatch(/[\s\\]/);
      expect([username, password]).toEqual(["", ""]);
      expect(hostname).toContain(".");
      expect(readWebsite(website)).toBe(website);
    },
  );

  test.prop([fc.domain()])("adds https to every bare domain", (domain) => {
    expect(readWebsite(domain)).toBe(`https://${domain}`);
  });
});
