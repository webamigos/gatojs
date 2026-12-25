import { readAuthoritativeSession } from "@/shared/lib/auth/request-auth";
import { prisma } from "@/shared/lib/prisma";
import type {
  ConnectRefusal,
  ConsentDetails,
  PickerDetails,
} from "../../contracts/connect.types";
import { displayClientName } from "../client-display-name";
import { clientNameOf } from "../client-name";
import { mayConnect } from "../connect-eligibility";
import {
  organizationOptionsOf,
  pickedOrganization,
} from "../connect-organization";
import { desktopAppAt } from "../desktop-apps";
import { LOOPBACK_HOSTS } from "../mcp-origin";
import { openConnection } from "../open-connection";

type PageData<T> =
  { refusal: ConnectRefusal | "signed-out" } | { refusal: null; data: T };

function isLoopback(uri: string): boolean {
  return LOOPBACK_HOSTS.includes(new URL(uri).hostname);
}

function opensOnThisComputer(uri: string): boolean {
  return desktopAppAt(uri) !== null || isLoopback(uri);
}

export async function getOrganizationPickerQuery(
  oauthQuery: string,
  locale: string,
): Promise<PageData<PickerDetails>> {
  const opened = await openConnection(
    await readAuthoritativeSession(),
    oauthQuery,
  );
  if (opened.refusal !== null) {
    return { refusal: opened.refusal };
  }
  const { userId, clientId } = opened.connection;
  const organizations = await organizationOptionsOf(userId);
  if (organizations.length === 0) {
    return { refusal: "no-organization" };
  }
  return {
    refusal: null,
    data: {
      clientName: await clientNameOf(clientId),
      organizations: organizations.toSorted((first, second) =>
        first.name.localeCompare(second.name, locale),
      ),
    },
  };
}

export async function getConsentQuery(
  oauthQuery: string,
): Promise<PageData<ConsentDetails>> {
  const opened = await openConnection(
    await readAuthoritativeSession(),
    oauthQuery,
  );
  if (opened.refusal !== null) {
    return { refusal: opened.refusal };
  }
  const { connection, request, email } = opened;
  const client = await prisma.oauthClient.findUnique({
    where: { clientId: connection.clientId },
    select: { name: true, redirectUris: true, disabled: true },
  });
  const organization = await pickedOrganization(connection);
  if (
    client === null ||
    client.disabled === true ||
    organization === null ||
    request.clearedSessionId !== connection.sessionId
  ) {
    return { refusal: "expired" };
  }
  if (!(await mayConnect(connection.userId, organization.id))) {
    return { refusal: "not-allowed" };
  }
  return {
    refusal: null,
    data: {
      clientName: displayClientName(client.name),
      redirectHost: new URL(request.redirectUri).host,
      desktopApp: desktopAppAt(request.redirectUri),
      runsOnThisComputer: client.redirectUris.every(opensOnThisComputer),
      organization,
      email,
    },
  };
}
