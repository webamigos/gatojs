interface PersonNames {
  firstName: string | null;
  lastName: string | null;
}

export function nameOfPerson({ firstName, lastName }: PersonNames): string {
  return [firstName, lastName].filter(Boolean).join(" ");
}
