import { defineSubscribers } from "@/shared/lib/events/define-events";
import { accountAuditSubscribers } from "./services/account-audit-subscribers";
import { organizationAuditSubscribers } from "./services/organization-audit-subscribers";

export const subscribers = defineSubscribers({
  ...organizationAuditSubscribers,
  ...accountAuditSubscribers,
});
