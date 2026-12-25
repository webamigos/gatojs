import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  addressFor,
  allow,
  continued,
  queryOf,
  type Visitor,
} from "./consent-world-fixture";
import { codeOf, exchangeCode, type TokenAnswer } from "./oauth-flow-fixture";
import type { TestLocale } from "./server-intl-fixture";
import { chooseWith, serverRequest } from "./server-request-fixture";

async function consentQuery(
  visitor: Visitor,
  clientId: string,
  organizationId: string,
): Promise<string> {
  const address = await addressFor(visitor, clientId);
  if (address.pathname !== "/oauth/organization") {
    return queryOf(address);
  }
  const oauthQuery = queryOf(address);
  await chooseWith(visitor, { oauthQuery, organizationId });
  return queryOf(await continued(visitor, oauthQuery));
}

export async function allowApp(
  visitor: Visitor,
  clientId: string,
  organizationId: string,
  consent: Record<string, string> = {},
): Promise<string> {
  const oauthQuery = await consentQuery(visitor, clientId, organizationId);
  const code = await codeOf(
    await allow(visitor, oauthQuery, organizationId, consent),
  );
  if (code === null) {
    throw new Error("the consent gave no code");
  }
  return code;
}

export async function connectApp(
  visitor: Visitor,
  clientId: string,
  organizationId: string,
  {
    exchange,
    consent,
  }: {
    exchange?: Record<string, string>;
    consent?: Record<string, string>;
  } = {},
): Promise<TokenAnswer> {
  const code = await allowApp(visitor, clientId, organizationId, consent);
  const answer = await exchangeCode(clientId, code, exchange);
  if (answer.status !== 200) {
    throw new Error(`the token endpoint answered ${answer.status}`);
  }
  return (await answer.json()) as TokenAnswer;
}

export async function actIn(
  visitor: Visitor,
  organizationId: string,
): Promise<void> {
  await prisma.session.update({
    where: { id: await visitor.sessionId() },
    data: { activeOrganizationId: organizationId },
  });
}

export async function disconnectWith(
  visitor: Visitor,
  input: unknown,
  {
    confirmation,
    locale = "en",
  }: { confirmation?: unknown; locale?: TestLocale } = {},
): Promise<OperationResult> {
  serverRequest.headers = await visitor.requestHeaders();
  serverRequest.locale = locale;
  const { disconnectCommand } =
    await import("@/features/mcp/services/commands/disconnect-command");
  return disconnectCommand(input, confirmation);
}
