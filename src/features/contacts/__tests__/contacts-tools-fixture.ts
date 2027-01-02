import { generatedTool } from "@/shared/lib/mcp-tools/__tests__/generated-tool-fixture";
import type {
  FoundCompanies,
  OpenFollowUps,
  ReadCompany,
  ReadPerson,
} from "../contracts/contacts-for-ai.schemas";

// WHY: the answer is not parsed here, so a field that the schema would cut off still fails a test.
async function answerOf(
  key: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const tool = generatedTool(key);
  return tool.run(tool.input.parse(input));
}

export async function searchCompanies(
  input: Record<string, unknown> = {},
): Promise<FoundCompanies> {
  return (await answerOf("contacts.search-companies", input)) as FoundCompanies;
}

export async function readCompany(id: string): Promise<ReadCompany> {
  return (await answerOf("contacts.get-company", { id })) as ReadCompany;
}

export async function readPerson(id: string): Promise<ReadPerson> {
  return (await answerOf("contacts.get-person", { id })) as ReadPerson;
}

export async function listFollowUps(
  input: Record<string, unknown> = {},
): Promise<OpenFollowUps> {
  return (await answerOf("contacts.list-follow-ups", input)) as OpenFollowUps;
}

export async function namesOfCompanies(
  input: Record<string, unknown> = {},
): Promise<string[]> {
  return (await searchCompanies(input)).items.map(({ name }) => name);
}

export async function daysOfFollowUps(
  input: Record<string, unknown> = {},
): Promise<string[]> {
  return (await listFollowUps(input)).items.map(({ dueOn }) => dueOn);
}
