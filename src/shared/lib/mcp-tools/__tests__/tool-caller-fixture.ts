import { Client } from "pg";
import { vi } from "vitest";
import {
  runWithRequestPrincipal,
  type RequestPrincipal,
} from "@/shared/lib/auth/request-principal";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { generatedTool } from "./generated-tool-fixture";

export interface Caller {
  userId: string;
  organizationId: string;
}

export interface Statement {
  text: string;
  values: unknown[];
}

export interface ToolPage {
  items: Record<string, unknown>[];
  hasMore: boolean;
}

interface Session {
  user: { id: string; role: string };
  session: {
    id: string;
    activeOrganizationId: string;
    impersonatedBy: string | null;
  };
}

const currentSession: { value: Session | null } = { value: null };

export const authOfTheSession = {
  auth: { api: { getSession: async () => currentSession.value } },
};

export function signIn({ userId, organizationId }: Caller): void {
  currentSession.value = {
    user: { id: userId, role: "user" },
    session: {
      id: "0190a000-0000-7000-8000-00000000000a",
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  };
}

export function signOut(): void {
  currentSession.value = null;
}

export async function callInBrowser(
  key: string,
  input: Record<string, unknown> = {},
): Promise<ToolPage> {
  const tool = generatedTool(key);
  const answer = await tool.run(tool.input.parse(input));
  return tool.output.parse(answer) as unknown as ToolPage;
}

export function callAs(
  caller: Caller,
  key: string,
  input: Record<string, unknown> = {},
): Promise<ToolPage> {
  const principal: RequestPrincipal = {
    ...caller,
    channel: "mcp",
    accountRole: "user",
    credentialId: "client-1",
    scopes: ["mcp:read"],
    correlationId: "0190a000-0000-7000-8000-000000000001",
  };
  return runWithRequestPrincipal(principal, () =>
    runInRequestOrganization(principal, () => callInBrowser(key, input)),
  );
}

function statementOf([sent, values]: unknown[]): Statement {
  const { text, values: own } = (
    typeof sent === "string" ? { text: sent } : sent
  ) as { text: string; values?: unknown[] };
  return { text, values: own ?? (Array.isArray(values) ? values : []) };
}

export async function statementsOf(
  run: () => Promise<unknown>,
): Promise<Statement[]> {
  const query = vi.spyOn(Client.prototype, "query");
  try {
    await run();
    return (query.mock.calls as unknown[][]).map(statementOf);
  } finally {
    query.mockRestore();
  }
}

export function readsOf(table: string, statements: Statement[]): Statement[] {
  return statements.filter(({ text }) =>
    text.includes(`FROM "public"."${table}"`),
  );
}

function boundTo(clause: string, { text, values }: Statement): number | null {
  const position = new RegExp(`\\b${clause} \\$(\\d+)`).exec(text)?.[1];
  return position === undefined ? null : Number(values[Number(position) - 1]);
}

export function pageWindowOf(statement: Statement) {
  return {
    limit: boundTo("LIMIT", statement),
    offset: boundTo("OFFSET", statement),
  };
}
