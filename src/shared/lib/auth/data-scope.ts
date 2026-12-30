import gatoConfig from "@/gato.config";
import type { Prisma } from "@/generated/prisma/client";
import { isId } from "@/shared/lib/ids";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import { isWholeCondition } from "./data-scope-condition";
import type { OrgContext } from "./org-context";
import { can, permissionModule, UnknownPermissionError } from "./permissions";

type RecordOf<Model extends Prisma.ModelName> =
  Prisma.TypeMap["model"][Model]["payload"]["scalars"];

export type ScopedModel = {
  [Model in Prisma.ModelName]: RecordOf<Model> extends {
    id: string;
    organizationId: string;
  }
    ? Model
    : never;
}[Prisma.ModelName];

export type WhereOf<Model extends ScopedModel> = NonNullable<
  Prisma.TypeMap["model"][Model]["operations"]["findFirst"]["args"]["where"]
>;

export type DataScopeClient = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0];

export type PersonContext = Pick<
  OrgContext,
  "userId" | "organizationId" | "userRole" | "orgRole" | "memberRole"
>;

export interface DataScopeDefinition<Model extends ScopedModel> {
  model: Model;
  everyRecord: string;
  own: (context: PersonContext) => WhereOf<Model>;
}

export interface DataScope<Model extends ScopedModel> {
  readonly model: Model;
  where(
    context: PersonContext,
    filters: WhereOf<Model> & { organizationId: string },
  ): { AND: WhereOf<Model>[] };
  every(reason: string): Record<string, never>;
  assertVisible(
    db: DataScopeClient,
    context: PersonContext,
    id: string,
    filters?: WhereOf<Model>,
  ): Promise<void>;
}

export class DataScopeContextError extends Error {
  name = "DataScopeContextError";

  constructor(model: string) {
    super(
      `The data scope of ${model} needs a person. A job or an API key uses every("<reason>").`,
    );
  }
}

export class DataScopeReasonError extends Error {
  name = "DataScopeReasonError";

  constructor(model: string) {
    super(`every() of the data scope of ${model} needs a reason.`);
  }
}

export class DataScopeConditionError extends Error {
  name = "DataScopeConditionError";

  constructor(model: string) {
    super(`own of the data scope of ${model} returned no condition.`);
  }
}

export class DataScopeOrganizationError extends Error {
  name = "DataScopeOrganizationError";

  constructor(model: string) {
    super(
      `The filters of the data scope of ${model} name another organization.`,
    );
  }
}

interface VisibleRecordDelegate {
  findFirst(args: {
    where: { AND: unknown[] };
    select: { id: true };
  }): Promise<{ id: string } | null>;
}

function delegateOf(db: DataScopeClient, model: string): VisibleRecordDelegate {
  const name = model.charAt(0).toLowerCase() + model.slice(1);
  return db[name as keyof DataScopeClient] as unknown as VisibleRecordDelegate;
}

// WHY: the registry leaves out a disabled module, but the generated files still load its code.
// Its scope then has no known permission, and can() refuses every read through it.
function belongsToDisabledModule(permission: string): boolean {
  const { modules }: GatoConfig = gatoConfig;
  return Object.entries(modules ?? {}).some(
    ([key, { enabled }]) =>
      enabled === false && permission.startsWith(`${key}.`),
  );
}

function assertKnownPermission(permission: string): void {
  if (
    permissionModule(permission) === null &&
    !belongsToDisabledModule(permission)
  ) {
    throw new UnknownPermissionError(permission);
  }
}

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function defineDataScope<const Model extends ScopedModel>({
  model,
  everyRecord,
  own,
}: DataScopeDefinition<Model>): DataScope<Model> {
  assertKnownPermission(everyRecord);

  function ownCondition(context: PersonContext): WhereOf<Model> {
    const condition = own(context);
    if (!isWholeCondition(condition)) {
      throw new DataScopeConditionError(model);
    }
    return condition;
  }

  const where: DataScope<Model>["where"] = (context, filters) => {
    const { userId, organizationId } = context;
    if (!isFilled(userId)) {
      throw new DataScopeContextError(model);
    }
    if (
      !isFilled(organizationId) ||
      filters.organizationId !== organizationId
    ) {
      throw new DataScopeOrganizationError(model);
    }
    return can(context, everyRecord)
      ? { AND: [filters] }
      : { AND: [filters, ownCondition(context)] };
  };

  return Object.freeze({
    model,
    where,
    every(reason: string) {
      if (!isFilled(reason)) {
        throw new DataScopeReasonError(model);
      }
      return {};
    },
    async assertVisible(
      db: DataScopeClient,
      context: PersonContext,
      id: string,
      filters?: WhereOf<Model>,
    ) {
      const { organizationId } = context;
      const visible = where(context, {
        organizationId,
      } as WhereOf<Model> & { organizationId: string });
      // WHY: Prisma drops an undefined id, and any visible record would then answer for it.
      const record = isId(id)
        ? await delegateOf(db, model).findFirst({
            where: {
              AND: [{ id }, ...visible.AND, ...(filters ? [filters] : [])],
            },
            select: { id: true },
          })
        : null;
      if (record === null) {
        const code = "core.record-not-found";
        throw new DomainError(code, { code });
      }
    },
  });
}
