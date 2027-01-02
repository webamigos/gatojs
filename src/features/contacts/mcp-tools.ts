import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import {
  contactIdSchema,
  findCompaniesInputSchema,
  foundCompaniesSchema,
  openFollowUpsInputSchema,
  openFollowUpsSchema,
  readCompanySchema,
  readPersonSchema,
} from "./contracts/contacts-for-ai.schemas";
import { findCompaniesQuery } from "./services/queries/find-companies-query";
import { findFollowUpsQuery } from "./services/queries/find-follow-ups-query";
import { readCompanyQuery } from "./services/queries/read-company-query";
import { readPersonQuery } from "./services/queries/read-person-query";

export const mcpTools = defineMcpTools("contacts", {
  "contacts.search-companies": defineQueryTool({
    title: "Search companies",
    description:
      "Finds companies in the contacts of the organization by part of the name, number, city or email. Gives id, name, city and group. Archived companies are left out. When hasMore is true, add the number of returned items to offset to read on.",
    input: findCompaniesInputSchema,
    output: foundCompaniesSchema,
    permission: "contacts.view",
    run: findCompaniesQuery,
  }),
  "contacts.get-company": defineQueryTool({
    title: "Read a company",
    description:
      "Reads one company by its id: number, address, email, phone, website, group, the person in charge and the people who work there. Gives null when there is no such company.",
    input: contactIdSchema,
    output: readCompanySchema,
    permission: "contacts.view",
    run: readCompanyQuery,
  }),
  "contacts.get-person": defineQueryTool({
    title: "Read a person",
    description:
      "Reads one person from the contacts by the id: name, email, phone and companies with job titles. Gives null when there is no such person or their personal data was removed.",
    input: contactIdSchema,
    output: readPersonSchema,
    permission: "contacts.view",
    run: readPersonQuery,
  }),
  "contacts.list-follow-ups": defineQueryTool({
    title: "List follow-ups",
    description:
      "Lists the open follow-ups, the earliest day first: day, customer, reason and who should do it. Days are in the timezone of the organization. When hasMore is true, add the number of returned items to offset to read on.",
    input: openFollowUpsInputSchema,
    output: openFollowUpsSchema,
    permission: "contacts.view",
    run: findFollowUpsQuery,
  }),
});
