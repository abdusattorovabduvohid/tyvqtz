// Новогоднее оформление включается и выключается само: 20 декабря — 10 января.
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" });

export interface NewYear {
  /** Год, который встречаем (или только что встретили). */
  year: number;
  /** Сколько дней осталось; 0 — уже наступил. */
  days: number;
}

export function newYear(now = new Date()): NewYear | null {
  const [y, m, d] = day.format(now).split("-").map(Number);
  if (m === 12 && d >= 20) return { year: y + 1, days: 32 - d };
  if (m === 1 && d <= 10) return { year: y, days: 0 };
  return null;
}
