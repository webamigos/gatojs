import type { GenericEndpointContext } from "better-auth";
import { env } from "@/env";
import { logger } from "@/shared/lib/logger";
import { maskEmail } from "@/shared/lib/redaction/mask-email";
import type { SendCoreMail } from "./email-verification";
import { claimMagicLinkCooldown } from "./magic-link-cooldown";
import { loadMagicLinkEligibility } from "./magic-link-eligibility";
import {
  findHintableInvitation,
  invitationIdFromNext,
  storeMagicLinkInvitationHint,
} from "./magic-link-invitation-hint";
import { magicLinkLandingUrl } from "./magic-link-url";
import { safeNextPath } from "./safe-next-path";

export interface MagicLinkRequestData {
  email: string;
  url: string;
  token: string;
}

export type SendMagicLink = (
  data: MagicLinkRequestData,
  ctx?: GenericEndpointContext,
) => Promise<void>;

const NOT_DELIVERED = "[AUTH] Sign-in link not delivered";
const NOT_HANDLED = "[AUTH] Sign-in link request failed";

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown";
}

function hintedInvitation(input: {
  next: string;
  email: string;
  now: Date;
}): Promise<string | null> {
  const invitationId = invitationIdFromNext(input.next);
  if (invitationId === null) {
    return Promise.resolve(null);
  }
  return findHintableInvitation({
    invitationId,
    email: input.email,
    now: input.now,
  });
}

export function createSendMagicLink(input: {
  expiresInMinutes: number;
  send: SendCoreMail;
  now?: () => Date;
}): SendMagicLink {
  const clock = input.now ?? (() => new Date());
  const appUrl = env.APP_URL.replace(/\/$/, "");

  async function deliver(
    data: MagicLinkRequestData,
    request: Request | undefined,
    next: string,
  ): Promise<boolean> {
    let delivered = false;
    await input.send(request, async (mail, emails, locale) => {
      const result = await mail.sendEmail({
        template: emails.magicLinkEmail,
        to: data.email,
        props: {
          signInUrl: magicLinkLandingUrl({
            appUrl,
            locale,
            token: data.token,
            next,
          }),
          expiresInMinutes: input.expiresInMinutes,
        },
        locale,
      });
      delivered = result.ok;
      return result;
    });
    return delivered;
  }

  async function storeHintAndDeliver(
    data: MagicLinkRequestData,
    request: Request | undefined,
    next: string,
    hint: { invitationId: string; expiresAt: Date } | null,
  ): Promise<boolean> {
    if (hint !== null) {
      await storeMagicLinkInvitationHint({ token: data.token, ...hint });
    }
    return deliver(data, request, next);
  }

  async function sendIfAllowed(
    data: MagicLinkRequestData,
    ctx: GenericEndpointContext | undefined,
  ): Promise<void> {
    const now = clock();
    const next = safeNextPath(
      new URL(data.url).searchParams.get("callbackURL"),
    );
    const [eligible, invitationId] = await Promise.all([
      loadMagicLinkEligibility(data.email, now),
      hintedInvitation({ next, email: data.email, now }),
    ]);
    const adapter = ctx?.context.internalAdapter;
    if (adapter === undefined) {
      return;
    }
    const claimed = await claimMagicLinkCooldown(adapter, data.email, now);
    if (!eligible || !claimed) {
      return;
    }
    const expiresAt = new Date(now.getTime() + input.expiresInMinutes * 60_000);
    const hint = invitationId === null ? null : { invitationId, expiresAt };
    const to = maskEmail(data.email);
    void storeHintAndDeliver(data, ctx?.request, next, hint).then(
      (delivered) => {
        if (!delivered) {
          logger.error(NOT_DELIVERED, { to });
        }
      },
      (error: unknown) => {
        logger.error(NOT_DELIVERED, { to, err: errorName(error) });
      },
    );
  }

  return async (data, ctx) => {
    try {
      await sendIfAllowed(data, ctx);
    } catch (error) {
      logger.error(NOT_HANDLED, {
        to: maskEmail(data.email),
        err: errorName(error),
      });
    }
  };
}
