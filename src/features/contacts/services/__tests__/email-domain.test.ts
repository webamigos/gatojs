import { describe, expect, it } from "vitest";
import { emailDomainOf } from "../email-domain";

describe("the domain of a company", () => {
  it.each([
    ["office@northwind.example", null, "northwind.example"],
    [
      "office@northwind.example",
      "https://contoso.example",
      "northwind.example",
    ],
    ["office@mail.northwind.example", null, "mail.northwind.example"],
    [null, "https://northwind.example", "northwind.example"],
    [null, "https://www.northwind.example/shop?a=1", "northwind.example"],
    [null, "HTTPS://WWW.Northwind.Example", "northwind.example"],
    [null, "http://www.northwind.example:8080", "northwind.example"],
    [null, "https://shop.northwind.example", "shop.northwind.example"],
    [null, "https://shop.www.example.com", "shop.www.example.com"],
    [null, "https://wwwnorthwind.example", "wwwnorthwind.example"],
    ["a@notgmail.com", null, "notgmail.com"],
  ])("of the email %j and the website %j is %s", (email, website, domain) => {
    expect(emailDomainOf({ email, website })).toBe(domain);
  });

  it("is empty without an email and a website", () => {
    expect(emailDomainOf({ email: null, website: null })).toBeNull();
  });

  it.each([
    "aol.com",
    "free.fr",
    "gmail.com",
    "gmx.com",
    "gmx.de",
    "gmx.net",
    "googlemail.com",
    "hotmail.com",
    "icloud.com",
    "interia.pl",
    "libero.it",
    "live.com",
    "mail.com",
    "mail.ru",
    "me.com",
    "msn.com",
    "o2.pl",
    "onet.eu",
    "onet.pl",
    "op.pl",
    "orange.fr",
    "outlook.com",
    "poczta.fm",
    "poczta.onet.pl",
    "proton.me",
    "protonmail.com",
    "seznam.cz",
    "t-online.de",
    "web.de",
    "wp.pl",
    "yahoo.com",
    "yandex.ru",
    "zoho.com",
  ])("is empty for the free mailbox %s, also with a website", (mailbox) => {
    const email = `northwind@${mailbox}`;

    expect(emailDomainOf({ email, website: null })).toBeNull();
    expect(
      emailDomainOf({ email, website: "https://northwind.example" }),
    ).toBeNull();
  });

  it("is empty for a website on the domain of a free mailbox", () => {
    expect(
      emailDomainOf({ email: null, website: "https://www.wp.pl/northwind" }),
    ).toBeNull();
  });
});
