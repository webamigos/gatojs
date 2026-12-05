export function isSuspended(
  user: { banned: boolean | null; banExpires: Date | null },
  now: Date,
): boolean {
  return (
    user.banned === true &&
    (user.banExpires === null || user.banExpires.getTime() >= now.getTime())
  );
}
