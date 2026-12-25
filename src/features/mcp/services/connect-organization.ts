import { prisma } from "@/shared/lib/prisma";
import type {
  Connection,
  ConnectOrganization,
  OrganizationOption,
} from "../contracts/connect.types";
import { roleMayConnect } from "./connect-eligibility";
import { findSelection } from "./connect-selection";

function membershipsOf(userId: string) {
  return prisma.member.findMany({
    where: { userId },
    select: { role: true, organization: { select: { id: true, name: true } } },
  });
}

export async function organizationsOf(
  userId: string,
): Promise<ConnectOrganization[]> {
  const memberships = await membershipsOf(userId);
  return memberships.map(({ organization }) => organization);
}

export async function organizationOptionsOf(
  userId: string,
): Promise<OrganizationOption[]> {
  const memberships = await membershipsOf(userId);
  return memberships.map(({ role, organization }) => ({
    ...organization,
    mayConnect: roleMayConnect(role),
  }));
}

// WHY: a stored choice always decides, also when it is too old or its organization is gone.
// Falling back to the remaining organization would connect one the user did not pick.
export async function pickedOrganization(
  connection: Connection,
): Promise<ConnectOrganization | null> {
  const organizations = await organizationsOf(connection.userId);
  const selection = await findSelection(connection);
  if (selection === null) {
    const [only] = organizations;
    return organizations.length === 1 && only !== undefined ? only : null;
  }
  if (selection.expired) {
    return null;
  }
  return (
    organizations.find(({ id }) => id === selection.organizationId) ?? null
  );
}
