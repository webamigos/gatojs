import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { exportFileName } from "../file-name";

const SAFE_HEADER =
  /^attachment; filename="[a-z0-9]+(?:-[a-z0-9]+)*-2026-12-31\.csv"; filename\*=UTF-8''[A-Za-z0-9%._~!-]+-2026-12-31\.csv$/;

describe("the name of an exported file", () => {
  it("has the title in lower case, without Polish letters and with single dashes", () => {
    expect(exportFileName("Klienci – Łódź", "2026-12-31", "xlsx")).toBe(
      "attachment; filename=\"klienci-lodz-2026-12-31.xlsx\"; filename*=UTF-8''klienci-lodz-2026-12-31.xlsx",
    );
  });

  it("has the ending of CSV and the given day", () => {
    expect(exportFileName("Customers", "2027-01-02", "csv")).toBe(
      "attachment; filename=\"customers-2027-01-02.csv\"; filename*=UTF-8''customers-2027-01-02.csv",
    );
  });

  it("changes every Polish letter, also a capital one", () => {
    expect(exportFileName("ZAŻÓŁĆ gęślą JAŹŃ", "2026-12-31", "csv")).toBe(
      "attachment; filename=\"zazolc-gesla-jazn-2026-12-31.csv\"; filename*=UTF-8''zazolc-gesla-jazn-2026-12-31.csv",
    );
  });

  it("has no dash at the start and no double dashes for signs around the words", () => {
    expect(exportFileName(" (Zamówienia) / 2026 ", "2026-12-31", "csv")).toBe(
      "attachment; filename=\"zamowienia-2026-2026-12-31.csv\"; filename*=UTF-8''zamowienia-2026-2026-12-31.csv",
    );
  });

  it.each([
    [
      "Клиенты Юг",
      "attachment; filename=\"export-2026-12-31.xlsx\"; filename*=UTF-8''%D0%BA%D0%BB%D0%B8%D0%B5%D0%BD%D1%82%D1%8B-%D1%8E%D0%B3-2026-12-31.xlsx",
    ],
    [
      "客户 列表",
      "attachment; filename=\"export-2026-12-31.xlsx\"; filename*=UTF-8''%E5%AE%A2%E6%88%B7-%E5%88%97%E8%A1%A8-2026-12-31.xlsx",
    ],
    [
      "客户 – / 列表",
      "attachment; filename=\"export-2026-12-31.xlsx\"; filename*=UTF-8''%E5%AE%A2%E6%88%B7-%E5%88%97%E8%A1%A8-2026-12-31.xlsx",
    ],
  ])("keeps the title %s only in the UTF-8 name", (title, header) => {
    expect(exportFileName(title, "2026-12-31", "xlsx")).toBe(header);
  });

  it.each([
    ["a quote", 'Klienci" ; filename="evil.exe'],
    ["a line break", "Klienci\r\nSet-Cookie: a=b"],
    ["a backslash", "Klienci\\"],
    ["only signs", '"\r\n"'],
    ["nothing", ""],
    ["a quote in a title without Latin letters", "客户\"'*\r\n列表"],
  ])("stays one safe header for %s", (_label, title) => {
    expect(exportFileName(title, "2026-12-31", "csv")).toMatch(SAFE_HEADER);
  });

  test.prop([fc.string({ unit: "binary" })])(
    "stays one safe header for any title",
    (title) => {
      expect(exportFileName(title, "2026-12-31", "csv")).toMatch(SAFE_HEADER);
    },
  );
});
