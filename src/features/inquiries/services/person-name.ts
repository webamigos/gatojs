interface PersonNames {
  firstName: string | null;
  lastName: string | null;
}

export function nameOfPerson({ firstName, lastName }: PersonNames): string {
  throw new Error("not implemented");
}
