import { isFreeMailbox } from "./free-mailboxes";

interface Addresses {
  email: string | null;
  website: string | null;
}

function ownDomain(domain: string): string | null {
  const name = domain.toLowerCase().replace(/^www\./, "");
  return isFreeMailbox(name) ? null : name;
}

export function emailDomainOf({ email, website }: Addresses): string | null {
  if (email !== null) {
    return ownDomain(email.slice(email.lastIndexOf("@") + 1));
  }
  return website === null ? null : ownDomain(new URL(website).hostname);
}
