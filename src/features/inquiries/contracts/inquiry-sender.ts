interface Sender {
  name: string | null;
  email: string;
}

export function senderName({ name, email }: Sender): string {
  return name ?? email;
}
