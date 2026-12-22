export function retentionCutoff(enqueuedAt: Date, olderThanDays: number): Date {
  return new Date(
    Date.UTC(
      enqueuedAt.getUTCFullYear(),
      enqueuedAt.getUTCMonth(),
      enqueuedAt.getUTCDate() - olderThanDays,
    ),
  );
}
