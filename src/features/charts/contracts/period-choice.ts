export const PERIOD_CHOICES = [
  "7d",
  "30d",
  "90d",
  "month",
  "year",
  "custom",
] as const;

export type PeriodChoice = (typeof PERIOD_CHOICES)[number];
