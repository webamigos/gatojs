// @vitest-environment node
import { expect, it } from "vitest";
import { checkInquiry } from "@/features/inquiries/inquiry-check";

it.each([
  [
    "a whole inquiry",
    {
      formId: "form-1",
      email: "anna@example.com",
      name: "Anna Nowak",
      phone: "+48 600 700 800",
      company: "Northwind",
      message: "How much is the cable?",
    },
  ],
  [
    "only an email and a message with a link",
    {
      formId: "form-1",
      email: "x@spam.example",
      name: null,
      phone: null,
      company: null,
      message: "https://spam.example",
    },
  ],
])("the check of a new project accepts %s", async (_label, inquiry) => {
  expect(await checkInquiry(inquiry)).toBe("accept");
});
