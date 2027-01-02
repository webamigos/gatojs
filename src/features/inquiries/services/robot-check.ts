const SHORTEST_FILLING_MS = 3000;

export function isRobot({
  trap,
  openedAt,
  now,
}: {
  trap: string;
  openedAt: number;
  now: number;
}): boolean {
  return trap !== "" || now - openedAt < SHORTEST_FILLING_MS;
}
