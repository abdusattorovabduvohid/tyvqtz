// Новогоднее оформление. Включает и убирает его суперадмин в панели
// контроля (lib/settings.ts → isNewYearOn), здесь только счёт дней.
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" });
const today = (now: Date) => day.format(now).split("-").map(Number);

export interface NewYear {
  /** Год, который встречаем (или уже встретили). */
  year: number;
  /** Сколько дней осталось; 0 — уже наступил. */
  days: number;
}

/** До июля поздравляем с наступившим годом, дальше ждём следующий. */
export function newYear(now = new Date()): NewYear {
  const [y, m, d] = today(now);
  if (m < 7) return { year: y, days: 0 };
  return { year: y + 1, days: (Date.UTC(y + 1, 0, 1) - Date.UTC(y, m - 1, d)) / 86_400_000 };
}

/** Праздничные дни: 20 декабря — 10 января. Нужны, пока переключатель ни разу не трогали. */
export function isHolidaySeason(now = new Date()): boolean {
  const [, m, d] = today(now);
  return (m === 12 && d >= 20) || (m === 1 && d <= 10);
}
