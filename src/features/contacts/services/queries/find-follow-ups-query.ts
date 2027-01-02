import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { rowsOfWindow, toOffsetPage } from "@/shared/lib/list/offset-window";
import { calendarDayInTimeZone, dateColumnToDay } from "@/shared/lib/timezone";
import {
  ASSIGNEE_EVERYONE,
  ASSIGNEE_MINE,
} from "../../contracts/follow-up-list.schemas";
import type {
  OpenFollowUps,
  OpenFollowUpsInput,
} from "../../contracts/contacts-for-ai.schemas";
import { followUpListWhere } from "../follow-up-filters";
import { openFollowUps } from "../open-follow-ups";
import { personName } from "../person-fields";

export async function findFollowUpsQuery({
  state,
  mine = false,
  ...window
}: OpenFollowUpsInput): Promise<OpenFollowUps> {
  throw new Error("not implemented");
}
