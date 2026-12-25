import type { OperationResult } from "@/shared/types/common";
import type { Visitor } from "./consent-world-fixture";
import { serverIntl, type TestLocale } from "./server-intl-fixture";

export const serverRequest: { headers: Headers; locale: TestLocale } = {
  headers: new Headers(),
  locale: "en",
};

export const nextHeaders = { headers: async () => serverRequest.headers };

export const nextIntlServer = serverIntl(serverRequest);

export async function chooseWith(
  visitor: Visitor,
  input: unknown,
): Promise<OperationResult> {
  serverRequest.headers = await visitor.requestHeaders();
  serverRequest.locale = "en";
  const { chooseOrganizationCommand } =
    await import("@/features/mcp/services/commands/choose-organization-command");
  return chooseOrganizationCommand(input);
}
