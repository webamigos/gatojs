export function hasSameEvents(left: string[], right: string[]): boolean {
  return (
    left.length === right.length && left.every((name) => right.includes(name))
  );
}
