import { makeTempDir } from "../../__tests__/helpers.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

export const ORDER_BLOCK = `model Order {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("orders")
}
`;

export const ARCHIVABLE_ORDER_BLOCK = `model Order {
  id             String    @id @default(uuid(7)) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime  @updatedAt @map("updated_at") @db.Timestamptz
  archivedAt     DateTime? @map("archived_at") @db.Timestamptz
  archivedById   String?   @map("archived_by_id") @db.Uuid

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("orders")
}
`;

export const ORDER_WITH_REASON_BLOCK = `model Order {
  id             String    @id @default(uuid(7)) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime  @updatedAt @map("updated_at") @db.Timestamptz
  archivedAt     DateTime? @map("archived_at") @db.Timestamptz
  archivedById   String?   @map("archived_by_id") @db.Uuid
  archiveReason  String?   @map("archive_reason")

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("orders")
}
`;

export const ARCHIVABLE_ORDER_ITEM_BLOCK = `model OrderItem {
  id             String    @id @default(uuid(7)) @db.Uuid
  organizationId String    @map("organization_id") @db.Uuid
  createdAt      DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime  @updatedAt @map("updated_at") @db.Timestamptz
  archivedAt     DateTime? @map("archived_at") @db.Timestamptz
  archivedById   String?   @map("archived_by_id") @db.Uuid

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  // gato:relations:start
  // gato:relations:end

  @@index([organizationId])
  @@map("order_items")
}
`;

export const SHOP_MODULE = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "shop",
  nav: [],
  routePrefixes: ["/shop"],
  commands: [],
});
`;

export const SHOP_MODULE_WITH_PERMISSION = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "shop",
  nav: [],
  routePrefixes: ["/shop"],
  commands: [],
  permissions: {
    "shop.archive": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-archive",
    },
  },
});
`;

export const ORDER_ARCHIVE = `import { defineArchive } from "@/shared/lib/archive/define-archive";

export const orderArchive = defineArchive({
  key: "shop.order",
  model: "Order",
});
`;

export const ORDER_ARCHIVE_OPTIONAL = `import { defineArchive } from "@/shared/lib/archive/define-archive";

export const orderArchive = defineArchive({
  key: "shop.order",
  model: "Order",
  reason: "optional",
});
`;

export const ORDER_ARCHIVE_REQUIRED = `import { defineArchive } from "@/shared/lib/archive/define-archive";

export const orderArchive = defineArchive({
  key: "shop.order",
  model: "Order",
  reason: "required",
});
`;

export const ORDER_ITEM_ARCHIVE = `import { defineArchive } from "@/shared/lib/archive/define-archive";

export const orderItemArchive = defineArchive({
  key: "shop.order-item",
  model: "OrderItem",
});
`;

export const ARCHIVE_ORDER_COMMAND = `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { orderArchive } from "../../order-archive";

const archiveOrder = defineCommand({
  key: "shop.archive-order",
  module: "shop",
  access: "module",
  input: archiveInputSchema,
  failureCode: "shop.archive-order-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["shop.order-archived"],
  run: (input, context, emit) =>
    runArchive(orderArchive, context, input, (tx, { recordId }) =>
      emit("shop.order-archived", { recordId }, { tx }),
    ),
});

export async function archiveOrderCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveOrder, input, confirmation);
}
`;

export const RESTORE_ORDER_COMMAND = `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { orderArchive } from "../../order-archive";

const restoreOrder = defineCommand({
  key: "shop.restore-order",
  module: "shop",
  access: "module",
  input: archiveInputSchema,
  failureCode: "shop.restore-order-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["shop.order-restored"],
  run: (input, context, emit) =>
    runRestore(orderArchive, context, input, (tx, { recordId }) =>
      emit("shop.order-restored", { recordId }, { tx }),
    ),
});

export async function restoreOrderCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreOrder, input, confirmation);
}
`;

export const ARCHIVE_ORDER_COMMAND_WITH_PERMISSION = `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { orderArchive } from "../../order-archive";

const archiveOrder = defineCommand({
  key: "shop.archive-order",
  module: "shop",
  access: "module",
  permission: "shop.archive",
  input: archiveInputSchema,
  failureCode: "shop.archive-order-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["shop.order-archived"],
  run: (input, context, emit) =>
    runArchive(orderArchive, context, input, (tx, { recordId }) =>
      emit("shop.order-archived", { recordId }, { tx }),
    ),
});

export async function archiveOrderCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveOrder, input, confirmation);
}
`;

export const ARCHIVE_ORDER_ITEM_COMMAND = `"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { orderItemArchive } from "../../order-item-archive";

const archiveOrderItem = defineCommand({
  key: "shop.archive-order-item",
  module: "shop",
  access: "module",
  input: archiveInputSchema,
  failureCode: "shop.archive-order-item-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["shop.order-item-archived"],
  run: (input, context, emit) =>
    runArchive(orderItemArchive, context, input, (tx, { recordId }) =>
      emit("shop.order-item-archived", { recordId }, { tx }),
    ),
});

export async function archiveOrderItemCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveOrderItem, input, confirmation);
}
`;

export const DELETE_ORDER_COMMAND = `"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteOrderSchema } from "../../contracts/shop.schemas";

type DeleteOrderResult = OperationResult<null>;

const deleteOrder = defineCommand({
  key: "shop.delete-order",
  module: "shop",
  access: "module",
  input: deleteOrderSchema,
  failureCode: "shop.delete-order-failed",
  deniedCode: "shop.delete-order-denied",
  invalidInputCode: () => "shop.delete-order-invalid",
  events: ["shop.order-deleted"],
  run: async ({ id }, context, emit): Promise<DeleteOrderResult> => {
    const { count } = await prisma.order.deleteMany({
      where: { id, organizationId: context.organizationId },
    });
    if (count === 0) {
      return failure("shop.delete-order-not-found");
    }
    emit("shop.order-deleted", { orderId: id });
    return { success: true, data: null };
  },
});

export async function deleteOrderCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<DeleteOrderResult> {
  return runCommand(deleteOrder, input, confirmation);
}
`;

export const DELETE_ARCHIVABLE_ORDER_COMMAND = `"use server";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { deleteOrderSchema } from "../../contracts/shop.schemas";

type DeleteOrderResult = OperationResult<null>;

const deleteOrder = defineCommand({
  key: "shop.delete-order",
  module: "shop",
  access: "module",
  input: deleteOrderSchema,
  failureCode: "shop.delete-order-failed",
  deniedCode: "shop.delete-order-denied",
  invalidInputCode: () => "shop.delete-order-invalid",
  events: ["shop.order-deleted"],
  run: async ({ id }, context, emit): Promise<DeleteOrderResult> => {
    const { count } = await prisma.order.deleteMany({
      where: {
        id,
        organizationId: context.organizationId,
        archivedAt: anyArchiveState,
      },
    });
    if (count === 0) {
      return failure("shop.delete-order-not-found");
    }
    emit("shop.order-deleted", { orderId: id });
    return { success: true, data: null };
  },
});

export async function deleteOrderCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<DeleteOrderResult> {
  return runCommand(deleteOrder, input, confirmation);
}
`;

const ORGANIZATIONS_PRISMA = `model Organization {
  id   String @id @default(uuid(7)) @db.Uuid
  name String

  @@map("organizations")
}
`;

type ArchiveProjectOptions = {
  feature?: string;
  prisma?: string | null;
  moduleSource?: string;
  locales?: string[];
  files?: Record<string, string>;
};

export async function makeArchiveProject(
  options: ArchiveProjectOptions = {},
): Promise<string> {
  const dir = await makeTempDir("gato-archive-");
  const { feature = "shop", locales = ["pl", "en"], prisma } = options;
  const folder = `src/features/${feature}`;
  const schema = `prisma/schema/${feature}.prisma`;
  const state = {
    ...FIXTURE_STATE,
    locales,
    defaultLocale: locales[0],
    projectModules: {
      [feature]: {
        manifest: {
          name: feature,
          version: "0.1.0",
          description: "Shop",
          requires: [],
          files: [`${folder}/**`],
        },
      },
    },
  };
  const files: Record<string, string> = {
    ".gato/state.json": `${JSON.stringify(state, null, 2)}\n`,
    [`${folder}/module.ts`]:
      options.moduleSource ?? SHOP_MODULE.replaceAll("shop", feature),
    [`${folder}/extension-points.json`]:
      '{\n  "stability": "experimental",\n  "description": "Shop"\n}\n',
    "prisma/schema/organizations.prisma": ORGANIZATIONS_PRISMA,
    ...options.files,
  };
  for (const locale of locales) {
    files[`${folder}/i18n/${locale}.json`] ??= '{\n  "nav": "Shop"\n}\n';
  }
  if (prisma !== null) {
    files[schema] = prisma ?? ARCHIVABLE_ORDER_BLOCK;
  }
  for (const [path, content] of Object.entries(files)) {
    await writeProjectFile(dir, path, content);
  }
  return dir;
}
