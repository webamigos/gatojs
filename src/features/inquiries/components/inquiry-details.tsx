import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { InquiryDetails } from "../contracts/inquiry.types";
import { SectionCard } from "./section-card";

interface DetailProps {
  label: string;
  isWide?: boolean;
  children: ReactNode;
}

interface InquiryDetailsViewProps {
  inquiry: InquiryDetails;
  receivedAt: string;
}

export function InquiryDetailsView({
  inquiry,
  receivedAt,
}: InquiryDetailsViewProps): never {
  throw new Error("not implemented");
}
