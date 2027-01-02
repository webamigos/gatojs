import { z } from "zod";
import { MAX_SEARCH_LENGTH } from "@/shared/lib/list/search-limit";
import { offsetWindowFields } from "@/shared/lib/list/offset-window";
import { FOLLOW_UP_STATES } from "./follow-up-list.schemas";

const searchField = z.string().trim().min(1).max(MAX_SEARCH_LENGTH).optional();

export const findCompaniesInputSchema = z.object({
  ...offsetWindowFields,
  search: searchField.describe(
    "Part of the name, the company number, the city or the email",
  ),
});

export const foundCompaniesSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      city: z.string().nullable(),
      groupName: z.string().nullable(),
    }),
  ),
  hasMore: z.boolean(),
});

export const contactIdSchema = z.object({ id: z.string() });

export const readCompanySchema = z.object({
  company: z
    .object({
      id: z.string(),
      name: z.string(),
      number: z.string().nullable(),
      street: z.string().nullable(),
      postalCode: z.string().nullable(),
      city: z.string().nullable(),
      country: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      website: z.string().nullable(),
      groupName: z.string().nullable(),
      ownerName: z.string().nullable(),
      people: z.array(
        z.object({
          id: z.string(),
          name: z.string().nullable(),
          jobTitle: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
});

export const readPersonSchema = z.object({
  person: z
    .object({
      id: z.string(),
      name: z.string().nullable(),
      email: z.string().nullable(),
      phone: z.string().nullable(),
      companies: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          jobTitle: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
});

export const openFollowUpsInputSchema = z.object({
  ...offsetWindowFields,
  state: z
    .enum(FOLLOW_UP_STATES)
    .optional()
    .describe("Only overdue, only for today, or only for later days"),
  mine: z
    .boolean()
    .optional()
    .describe("true: only the follow-ups of the signed-in person"),
});

export const openFollowUpsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      dueOn: z.iso.date(),
      customer: z.string(),
      reason: z.string().nullable(),
      assigneeName: z.string().nullable(),
    }),
  ),
  hasMore: z.boolean(),
});

export type FindCompaniesInput = z.output<typeof findCompaniesInputSchema>;
export type FoundCompanies = z.output<typeof foundCompaniesSchema>;
export type ReadCompany = z.output<typeof readCompanySchema>;
export type ReadPerson = z.output<typeof readPersonSchema>;
export type OpenFollowUpsInput = z.output<typeof openFollowUpsInputSchema>;
export type OpenFollowUps = z.output<typeof openFollowUpsSchema>;
