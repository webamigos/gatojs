type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

interface WeekInfo {
  firstDay: number;
}

interface LocaleWithWeek {
  language: string;
  getWeekInfo?: () => WeekInfo;
  weekInfo?: WeekInfo;
}

const MONDAY = 1;

export function firstWeekday(locale: string): Weekday {
  const known: LocaleWithWeek = new Intl.Locale(locale);
  const week = known.getWeekInfo?.() ?? known.weekInfo;
  const firstDay = week?.firstDay ?? MONDAY;
  return (firstDay % 7) as Weekday;
}
