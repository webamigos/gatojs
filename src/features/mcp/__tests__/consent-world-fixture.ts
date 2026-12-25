import { serializeSignedCookie } from "better-call";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import {
  authorizePath,
  clearOauthTables,
  nextAddress,
  PASSWORD,
} from "./oauth-flow-fixture";

export const ANNA = "anna@example.com";
export const BASIA = "basia@example.com";
const SESSION_COOKIE = "better-auth.session_token";

export interface World {
  annaId: string;
  basiaId: string;
  alfaId: string;
  betaId: string;
  gammaId: string;
}

export interface Visitor {
  browser: AuthBrowser;
  requestHeaders(): Promise<Headers>;
  sessionId(): Promise<string>;
}

export interface Selection {
  sessionId: string;
  clientId: string;
  userId: string;
  organizationId: string;
  createdAt: Date;
}

async function passwordUser(
  email: string,
  role?: "admin" | "superadmin",
): Promise<string> {
  const { id } = await createPasswordUser({
    email,
    password: PASSWORD,
    factor: "none",
    role,
  });
  return id;
}

export async function seedWorld(
  options: { keepSigningKey?: boolean } = {},
): Promise<World> {
  await resetDatabase();
  await clearOauthTables(options);
  const annaId = await passwordUser(ANNA);
  const basiaId = await passwordUser(BASIA);
  const ownerId = await passwordUser("gosia@example.com");
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const { id: betaId } = await createOrganization({
    name: "Beta",
    createdAt,
    members: [
      { userId: ownerId, role: "owner" },
      { userId: annaId, role: "member" },
    ],
  });
  const { id: alfaId } = await createOrganization({
    name: "Alfa",
    createdAt,
    members: [
      { userId: annaId, role: "owner" },
      { userId: basiaId, role: "member" },
    ],
  });
  const { id: gammaId } = await createOrganization({
    name: "Gamma",
    createdAt,
    members: [{ userId: ownerId, role: "owner" }],
  });
  return { annaId, basiaId, alfaId, betaId, gammaId };
}

export async function addGlobalUser(
  email: string,
  role: "admin" | "superadmin",
  memberOf: readonly string[],
): Promise<string> {
  const userId = await passwordUser(email, role);
  for (const organizationId of memberOf) {
    await addMember(organizationId, userId, "member");
  }
  return userId;
}

export async function addMember(
  organizationId: string,
  userId: string,
  role: "owner" | "admin" | "member",
): Promise<void> {
  await prisma.member.create({ data: { organizationId, userId, role } });
}

export async function removeMember(
  organizationId: string,
  userId: string,
): Promise<void> {
  const { count } = await prisma.member.deleteMany({
    where: { organizationId, userId },
  });
  if (count !== 1) {
    throw new Error("the member to remove does not exist");
  }
}

export function visitorWithoutSession(): Visitor {
  let sent = "";
  const browser = openAuthBrowser((request) => {
    sent = request.headers.get("cookie") ?? "";
    return auth.handler(request);
  });
  return {
    browser,
    async requestHeaders() {
      await browser.get("/ok");
      return new Headers({ cookie: sent });
    },
    async sessionId() {
      const response = await browser.get(
        "/get-session?disableCookieCache=true",
      );
      const body = (await response.json()) as { session: { id: string } };
      return body.session.id;
    },
  };
}

export async function signedIn(email: string): Promise<Visitor> {
  const visitor = visitorWithoutSession();
  const response = await visitor.browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  if (response.status !== 200) {
    throw new Error(`the sign-in answered ${response.status}`);
  }
  return visitor;
}

export async function impersonated(userId: string): Promise<Visitor> {
  const adminId = await passwordUser("root@example.com", "superadmin");
  const token = "impersonated-session-token";
  await prisma.session.create({
    data: {
      userId,
      token,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      impersonatedBy: adminId,
    },
  });
  const cookie = await serializeSignedCookie(
    SESSION_COOKIE,
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  const visitor = visitorWithoutSession();
  visitor.browser.setCookie(
    SESSION_COOKIE,
    cookie.split(";")[0]?.slice(SESSION_COOKIE.length + 1) ?? "",
  );
  return visitor;
}

export async function addressFor(
  { browser }: Visitor,
  clientId: string,
  redirectUri?: string,
): Promise<URL> {
  const response = await browser.get(authorizePath(clientId, redirectUri));
  const address = await nextAddress(response);
  if (address === null) {
    throw new Error(`authorize answered ${response.status} without an address`);
  }
  return address;
}

export async function continued(
  { browser }: Visitor,
  oauthQuery: string,
): Promise<URL> {
  const response = await browser.post("/oauth2/continue", {
    postLogin: true,
    oauth_query: oauthQuery,
  });
  const address = await nextAddress(response);
  if (address === null) {
    throw new Error(`continue answered ${response.status} without an address`);
  }
  return address;
}

export function queryOf(address: URL): string {
  return address.search.slice(1);
}

export function allow(
  { browser }: Visitor,
  oauthQuery: string,
  organizationId: string,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  return browser.post("/oauth2/consent", {
    accept: true,
    organization_id: organizationId,
    oauth_query: oauthQuery,
    ...extra,
  });
}

export async function storeSelection(data: Selection): Promise<void> {
  await prisma.mcpConnectSelection.create({ data });
}

export function storedSelections(): Promise<Selection[]> {
  return withoutTenantScope("test: every stored choice", () =>
    prisma.mcpConnectSelection.findMany({
      select: {
        sessionId: true,
        clientId: true,
        userId: true,
        organizationId: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
  );
}
