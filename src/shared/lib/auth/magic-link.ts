import type { BetterAuthPlugin } from "better-auth";
import { magicLink } from "better-auth/plugins";
import type { AuthSettings } from "@/shared/lib/modules/gato-config-auth";
import type { SendCoreMail } from "./email-verification";
import { createSendMagicLink } from "./magic-link-delivery";

const MAGIC_LINK_RATE_LIMIT = { window: 60, max: 5 };

export function magicLinkPlugins(input: {
  settings: AuthSettings;
  send: SendCoreMail;
}): BetterAuthPlugin[] {
  const settings = input.settings.magicLink;
  if (settings === null) {
    return [];
  }
  return [
    magicLink({
      expiresIn: settings.expiresInMinutes * 60,
      storeToken: "hashed",
      disableSignUp: false,
      rateLimit: MAGIC_LINK_RATE_LIMIT,
      sendMagicLink: createSendMagicLink({
        expiresInMinutes: settings.expiresInMinutes,
        send: input.send,
      }),
    }),
  ];
}
