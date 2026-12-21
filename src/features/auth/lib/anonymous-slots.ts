import { env } from "@/env";
import { moduleSlots } from "@/modules.generated";
import {
  anonymousViewer,
  visibleContributions,
} from "@/shared/lib/modules/slot-access";
import type { ServerSlotId } from "@/shared/lib/modules/slots";
import { configuredSocialProviderOptions } from "./social-provider-options";

const SOCIAL_PROVIDERS_CONTRIBUTION_ID = "auth.social-providers";

export function authPageViewer() {
  return anonymousViewer(env.MULTI_ORG);
}

function rendersContent({ id }: { id: string }): boolean {
  return (
    id !== SOCIAL_PROVIDERS_CONTRIBUTION_ID ||
    configuredSocialProviderOptions().length > 0
  );
}

export function hasVisibleContributions(id: ServerSlotId): boolean {
  return visibleContributions(moduleSlots, id, authPageViewer()).some(
    rendersContent,
  );
}
