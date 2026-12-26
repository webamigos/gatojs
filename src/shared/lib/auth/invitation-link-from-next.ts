import {
  readInvitationLinkValue,
  type InvitationReference,
} from "./invitation-link-value";
import { nextDestination } from "./safe-next-path";

const INVITATION_PAGE = "/accept-invitation/";

export function invitationLinkFromNext(
  next: unknown,
): InvitationReference | null {
  const { path } = nextDestination(next);
  return path.startsWith(INVITATION_PAGE)
    ? readInvitationLinkValue(path.slice(INVITATION_PAGE.length))
    : null;
}
