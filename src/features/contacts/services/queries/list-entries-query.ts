import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { prisma } from "@/shared/lib/prisma";
import {
  entryKindSchema,
  listEntriesSchema,
  writeCursor,
  type EntryCursor,
} from "../../contracts/entry.schemas";
import type { EntryPage } from "../../contracts/entry.types";
import { companyScope } from "../company-scope";
import { canChangeEntry } from "../entry-rules";
import { personName } from "../person-fields";
import { personScope } from "../person-scope";

const PAGE_SIZE = 20;
const SEES_ENTRY = "who sees an entry also sees whom it is about";
const NO_ENTRIES: EntryPage = { entries: [], nextCursor: null };

// WHY: several entries can have the same time, so the id decides between them.


export async function listEntriesQuery(input: unknown): Promise<EntryPage> {
  throw new Error("not implemented");
}
