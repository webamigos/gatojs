import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { downloadHeaders } from "../download-headers";

describe("downloadHeaders", () => {
  it("defaults to an attachment that is private and not stored, with nosniff and a sandbox CSP", () => {
    expect(
      downloadHeaders({
        fileName: "report.pdf",
        contentType: "application/pdf",
      }),
    ).toStrictEqual({
      "Content-Type": "application/pdf",
      "Content-Disposition":
        "attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    });
  });

  it("serves an inline public file as immutable for one year", () => {
    expect(
      downloadHeaders({
        fileName: "report.pdf",
        contentType: "application/pdf",
        disposition: "inline",
        cacheability: "public-immutable",
      }),
    ).toStrictEqual({
      "Content-Type": "application/pdf",
      "Content-Disposition":
        "inline; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  });

  it("keeps the private cache policy when only the disposition is set to inline", () => {
    expect(
      downloadHeaders({
        fileName: "report.pdf",
        contentType: "application/pdf",
        disposition: "inline",
      }),
    ).toStrictEqual({
      "Content-Type": "application/pdf",
      "Content-Disposition":
        "inline; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    });
  });

  it("keeps the attachment disposition when only the cacheability is set to public-immutable", () => {
    expect(
      downloadHeaders({
        fileName: "report.pdf",
        contentType: "application/pdf",
        cacheability: "public-immutable",
      }),
    ).toStrictEqual({
      "Content-Type": "application/pdf",
      "Content-Disposition":
        "attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "public, max-age=31536000, immutable",
    });
  });

  it("honours explicit attachment and private values", () => {
    expect(
      downloadHeaders({
        fileName: "logo.png",
        contentType: "image/png",
        disposition: "attachment",
        cacheability: "private",
      }),
    ).toStrictEqual({
      "Content-Type": "image/png",
      "Content-Disposition":
        "attachment; filename=\"logo.png\"; filename*=UTF-8''logo.png",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cache-Control": "private, no-store",
    });
  });

  it("replaces non-ASCII characters and quotes in filename and percent-encodes filename*", () => {
    expect(
      downloadHeaders({
        fileName: 'zażółć "x".png',
        contentType: "image/png",
        disposition: "attachment",
      })["Content-Disposition"],
    ).toBe(
      "attachment; filename=\"za____ _x_.png\"; filename*=UTF-8''za%C5%BC%C3%B3%C5%82%C4%87%20%22x%22.png",
    );
  });

  test.prop(
    [
      fc.string({ unit: "grapheme" }),
      fc.stringMatching(/^[a-z]{1,12}\/[a-z0-9.+-]{1,20}$/),
      fc.option(fc.constantFrom("inline" as const, "attachment" as const), {
        nil: undefined,
      }),
      fc.option(
        fc.constantFrom("private" as const, "public-immutable" as const),
        { nil: undefined },
      ),
    ],
    { numRuns: 200 },
  )(
    "always sends nosniff, the sandbox CSP and the given Content-Type, with exactly five headers",
    (fileName, contentType, disposition, cacheability) => {
      const headers = downloadHeaders({
        fileName,
        contentType,
        ...(disposition === undefined ? {} : { disposition }),
        ...(cacheability === undefined ? {} : { cacheability }),
      });

      expect(Object.keys(headers).sort()).toEqual([
        "Cache-Control",
        "Content-Disposition",
        "Content-Security-Policy",
        "Content-Type",
        "X-Content-Type-Options",
      ]);
      expect(headers["X-Content-Type-Options"]).toBe("nosniff");
      expect(headers["Content-Security-Policy"]).toBe(
        "sandbox; default-src 'none'",
      );
      expect(headers["Content-Type"]).toBe(contentType);
      expect(
        headers["Content-Disposition"]!.startsWith(
          `${disposition ?? "attachment"}; filename="`,
        ),
      ).toBe(true);
      expect(headers["Cache-Control"]).toBe(
        cacheability === "public-immutable"
          ? "public, max-age=31536000, immutable"
          : "private, no-store",
      );
    },
  );
});
