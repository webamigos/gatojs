import { betterAuth, type GenericEndpointContext } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { expect } from "vitest";

const SECRET = "fixture-secret-of-at-least-32-characters";

const auth = betterAuth({
  baseURL: "http://localhost:3000",
  secret: SECRET,
  logger: { disabled: true },
});

export function endpointAuthContext() {
  return auth.$context;
}

export interface EndpointOutcome<T> {
  result?: T;
  error?: unknown;
  setCookies: string[];
}

export function openSession(input: {
  id: string;
  userId: string;
  twoFactorEnabled?: boolean | null;
}) {
  const { id, userId, twoFactorEnabled } = input;
  return { session: { id, userId }, user: { id: userId, twoFactorEnabled } };
}

export async function insideEndpoint<T>(
  input: { path: string; session?: ReturnType<typeof openSession> | null },
  run: (context: GenericEndpointContext) => T | Promise<T>,
): Promise<EndpointOutcome<T>> {
  const outcome: EndpointOutcome<T> = { setCookies: [] };
  const endpoint = createAuthMiddleware(async (ctx) => {
    try {
      outcome.result = await run(ctx as unknown as GenericEndpointContext);
    } catch (error) {
      outcome.error = error;
    }
    outcome.setCookies = ctx.responseHeaders.getSetCookie();
  });
  await endpoint({
    path: input.path,
    headers: new Headers(),
    context: { ...(await endpointAuthContext()), session: input.session },
  } as never);
  return outcome;
}

export const SESSION_EXPIRED = {
  statusCode: 401,
  body: { code: "SESSION_EXPIRED" },
};

export const FORGOTTEN_SESSION_COOKIES = expect.arrayContaining([
  expect.stringMatching(/^better-auth\.session_token=;.*Max-Age=0/),
  expect.stringMatching(/^better-auth\.session_data=;.*Max-Age=0/),
]);
