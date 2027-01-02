interface Sender {
  name: string | null;
  email: string | null;
}

// WHY: both are empty only after the personal data of a linked person was removed.
export function senderName({ name, email }: Sender): string | null {
  return name ?? email;
}

interface SplitName {
  firstName: string;
  lastName: string;
}

export function splitName(name: string | null): SplitName {
  const words = (name ?? "").split(/\s+/).filter(Boolean);
  const lastName = words.pop() ?? "";
  return { firstName: words.join(" "), lastName };
}
