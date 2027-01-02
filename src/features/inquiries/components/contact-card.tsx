import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import type { ContactMatch, InquiryDetails } from "../contracts/inquiry.types";
import { LinkContact } from "./link-contact";
import { SectionCard } from "./section-card";

interface ContactCardProps {
  inquiry: InquiryDetails;
  matches: readonly ContactMatch[] | null;
  canOpenContacts: boolean;
  actions: ReactNode;
}

interface ContactLinkProps {
  href: string;
  name: string;
  isLink: boolean;
}

export function ContactCard({
  inquiry,
  matches,
  canOpenContacts,
  actions,
}: ContactCardProps): never {
  throw new Error("not implemented");
}
