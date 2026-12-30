type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

interface LocaleWithWeek {
  language: string;
  getWeekInfo?: () => { firstDay: number };
}

const MONDAY = 1;

export function firstWeekday(locale: string): Weekday {
  const known: LocaleWithWeek = new Intl.Locale(locale);
  const firstDay = known.getWeekInfo?.().firstDay ?? MONDAY;
  return (firstDay % 7) as Weekday;
}
