import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { STATUS_BADGES, type InquiryStatus } from "../contracts/inquiry-status";

export function StatusBadge({ status }: { status: InquiryStatus }): never {
  throw new Error("not implemented");
}
