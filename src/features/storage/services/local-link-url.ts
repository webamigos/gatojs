import { env } from "@/env";
import { createLinkToken, type LinkGrant } from "./link-token";

export function localLinkUrl(grant: LinkGrant): string {
  return new URL(`/api/storage/links/${createLinkToken(grant)}`, env.APP_URL)
    .href;
}
