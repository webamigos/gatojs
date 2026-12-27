import { randomBytes } from "node:crypto";
import { project } from "@/shared/config/project";
import { appName } from "@/shared/lib/app/identity";
import { auth } from "@/shared/lib/auth";
import { ORG_ROLES, USER_ROLES } from "@/shared/lib/auth/roles";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { emitEvent } from "@/shared/lib/events";
import { runOrganizationSetup } from "@/shared/lib/modules/setup";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { passwordMinLength } from "@/shared/lib/app/password-min-length";
import { prisma } from "@/shared/lib/prisma";

const GENERATED_PASSWORD_LENGTH = 20;

function generatePassword(): string {
  const length = Math.max(GENERATED_PASSWORD_LENGTH, passwordMinLength());
  return randomBytes(Math.ceil((length * 3) / 4))
    .toString("base64url")
    .slice(0, length);
}

export type GlobalAdminRole = "admin" | "superadmin";

export type AdminCreateOptions = {
  email: string;
  role?: GlobalAdminRole;
  password?: string;
  name?: string;
  orgName?: string;
  timezone?: string | null;
  yes: boolean;
  interactive: boolean;
  confirm: (question: string) => Promise<boolean>;
};

export type AdminCreateResult = {
  userId: string;
  organizationId: string;
  createdUser: boolean;
  createdOrganization: boolean;
  generatedPassword: string | null;
  timezone: string | null;
};

export const NO_TERMINAL_PASSWORD_MESSAGE =
  "No terminal to show a generated password: pass --password or set ADMIN_PASSWORD";

export class AdminCreateError extends Error {
  constructor(
    message: string,
    readonly generatedPassword: string | null,
  ) {
    super(message);
    this.name = "AdminCreateError";
  }
}

export function slugifyOrgName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const GLOBAL_ADMIN_ROLES: readonly string[] = [
  USER_ROLES.ADMIN,
  USER_ROLES.SUPERADMIN,
];

const ROLE_RANK: Record<string, number> = {
  [USER_ROLES.ADMIN]: 1,
  [USER_ROLES.SUPERADMIN]: 2,
};

function assertKnownRole(role: string): asserts role is GlobalAdminRole {
  if (!GLOBAL_ADMIN_ROLES.includes(role)) {
    throw new Error(
      `Unknown role: ${role} (allowed: ${GLOBAL_ADMIN_ROLES.join(", ")})`,
    );
  }
}

async function raiseRole(
  account: { id: string; email: string; role: string },
  role: GlobalAdminRole,
): Promise<void> {
  const { afterCommit } = await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: account.id, role: account.role },
      data: { role },
    });
    if (count !== 1) {
      throw new Error(
        `The role of ${account.email} changed in the meantime. Run the command again`,
      );
    }
    return emitEvent(
      { organizationId: null, actorUserId: null },
      "users.role-changed",
      {
        userId: account.id,
        previousRole: roleFromStored(account.role),
        role,
      },
      { tx },
    );
  });
  await afterCommit();
}

async function ensureUser(
  options: AdminCreateOptions & { role: GlobalAdminRole },
): Promise<{
  userId: string;
  created: boolean;
  generatedPassword: string | null;
}> {
  const existing = await prisma.user.findUnique({
    where: { email: options.email },
  });

  if (!existing) {
    const providedPassword = options.password?.trim() ? options.password : null;
    const showsPassword = providedPassword === null && passwordEnabled();
    if (showsPassword && !options.interactive) {
      throw new AdminCreateError(NO_TERMINAL_PASSWORD_MESSAGE, null);
    }
    const password = providedPassword ?? generatePassword();
    const { user } = await auth.api.createUser({
      body: {
        email: options.email,
        password,
        name: options.name ?? options.email.split("@")[0],
        role: options.role,
        data: { emailVerified: true },
      },
    });
    return {
      userId: user.id,
      created: true,
      generatedPassword: showsPassword ? password : null,
    };
  }

  if (
    (ROLE_RANK[roleFromStored(existing.role)] ?? 0) < ROLE_RANK[options.role]
  ) {
    const approved =
      options.yes ||
      (await options.confirm(
        `User ${options.email} already exists. Grant role ${options.role}? [y/N]`,
      ));
    if (!approved) {
      throw new Error("Aborted");
    }
    await raiseRole(existing, options.role);
  }
  return { userId: existing.id, created: false, generatedPassword: null };
}

type OwnedOrganization =
  | { organizationId: string; created: false; addedMemberId: string | null }
  | {
      organizationId: string;
      created: true;
      name: string;
      slug: string;
      timezone: string | null;
    };

async function emitOrganizationCreated(
  userId: string,
  organization: OwnedOrganization,
): Promise<void> {
  if (!organization.created) {
    return;
  }
  await emitEvent(
    { organizationId: organization.organizationId, actorUserId: userId },
    "organizations.created",
    { name: organization.name, slug: organization.slug, ownerUserId: userId },
  );
}

async function emitOwnerMemberAdded(
  userId: string,
  organization: OwnedOrganization,
): Promise<void> {
  if (organization.created || organization.addedMemberId === null) {
    return;
  }
  await emitEvent(
    { organizationId: organization.organizationId, actorUserId: userId },
    "organizations.member-added",
    { memberId: organization.addedMemberId, userId, role: ORG_ROLES.OWNER },
  );
}

async function ensureOrganizationOwner(
  userId: string,
  orgName: string,
  timezone: string | null,
): Promise<OwnedOrganization> {
  return prisma.$transaction(async (tx) => {
    const oldest = await tx.organization.findFirst({
      orderBy: { createdAt: "asc" },
    });

    if (!oldest) {
      const organization = await tx.organization.create({
        data: {
          name: orgName,
          slug: slugifyOrgName(orgName) || project.slug,
          timezone,
          members: { create: { userId, role: ORG_ROLES.OWNER } },
        },
      });
      return {
        organizationId: organization.id,
        name: organization.name,
        slug: organization.slug,
        timezone,
        created: true,
      };
    }

    const membership = await tx.member.findFirst({
      where: { organizationId: oldest.id, userId },
    });
    if (membership) {
      return {
        organizationId: oldest.id,
        created: false,
        addedMemberId: null,
      };
    }
    const added = await tx.member.create({
      data: {
        organizationId: oldest.id,
        userId,
        role: ORG_ROLES.OWNER,
      },
      select: { id: true },
    });
    return {
      organizationId: oldest.id,
      created: false,
      addedMemberId: added.id,
    };
  });
}

export async function adminCreate(
  rawOptions: AdminCreateOptions,
): Promise<AdminCreateResult> {
  const role = rawOptions.role ?? USER_ROLES.ADMIN;
  assertKnownRole(role);
  const options = {
    ...rawOptions,
    role,
    email: rawOptions.email.toLowerCase(),
  };
  const user = await ensureUser(options);
  try {
    const organization = await ensureOrganizationOwner(
      user.userId,
      options.orgName ?? appName(),
      options.timezone ?? null,
    );
    await emitOrganizationCreated(user.userId, organization);
    await emitOwnerMemberAdded(user.userId, organization);
    if (organization.created) {
      await runOrganizationSetup(organization.organizationId, { hook: "seed" });
    }
    return {
      userId: user.userId,
      organizationId: organization.organizationId,
      createdUser: user.created,
      createdOrganization: organization.created,
      generatedPassword: user.generatedPassword,
      timezone: organization.created ? organization.timezone : null,
    };
  } catch (error) {
    if (user.generatedPassword) {
      throw new AdminCreateError(
        error instanceof Error ? error.message : String(error),
        user.generatedPassword,
      );
    }
    throw error;
  }
}
