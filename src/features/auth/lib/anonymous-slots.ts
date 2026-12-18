import { env } from "@/env";
import { moduleSlots } from "@/modules.generated";
import {
  anonymousViewer,
  visibleContributions,
} from "@/shared/lib/modules/slot-access";
import type { ServerSlotId } from "@/shared/lib/modules/slots";

export function authPageViewer() {
  return anonymousViewer(env.MULTI_ORG);
}

export function hasVisibleContributions(id: ServerSlotId): boolean {
  return visibleContributions(moduleSlots, id, authPageViewer()).length > 0;
}
