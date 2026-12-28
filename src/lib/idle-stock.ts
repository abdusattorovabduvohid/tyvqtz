// «Yotib qolgan» — товары склада без движения.
//
// Дня прихода в «Материальном отчёте» 1С нет, поэтому ни дат прихода, ни числа
// дней не показываем. Известно одно: партия была в остатке на начало периода
// и за период не двигалась — «без движения с июля».
// Файл попадает в клиентский бандл: серверных импортов тут быть не должно.

export interface IdleLot {
  /** Партия уже лежала на эту дату (YYYY-MM-DD) и с тех пор не двигалась. */
  before: string;
  qty: number;
}

export interface IdleItem {
  code: string;
  name: string;
  unit: string;
  /** Весь остаток этого кода на складе — вместе с партиями, что двигались. */
  store: number;
  /** Неподвижные партии, самая старая — первой. */
  lots: IdleLot[];
}

export interface IdleStock {
  /** На какую дату остаток (YYYY-MM-DD). */
  asOf: string;
  /** Склад, по которому сделан отчёт. */
  place: string;
  items: IdleItem[];
}

const UZ_MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun",
  "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
];
const RU_MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];

/** Месяц для «{month}dan beri» / «с {month}»; год — если он не текущий. */
export function sinceMonth(iso: string, asOf: string, lang: string): string {
  const [y, m] = iso.split("-");
  if (lang === "ru") return RU_MONTHS[+m - 1] + (y === asOf.slice(0, 4) ? "" : ` ${y}`);
  return (y === asOf.slice(0, 4) ? "" : `${y}-yil `) + UZ_MONTHS[+m - 1];
}

/** 2026-07-01 → 01.07.2026 */
export const dmy = (iso: string): string => iso.split("-").reverse().join(".");

export const idleQty = (it: IdleItem): number =>
  Math.round(it.lots.reduce((n, l) => n + l.qty, 0) * 1e6) / 1e6;

/** С какой даты не двигается самая старая партия. */
export const oldest = (it: IdleItem): string => it.lots[0].before;

/** Сроки заданы заводом: 6 месяцев без движения — неликвид, 3 — малоликвид. */
export type IdleClass = "dead" | "slow" | "recent";
export const DEAD_MONTHS = 6;
export const SLOW_MONTHS = 3;
// Отчёт за месяц берут в его последние дни (01.07–28.12), а не ровно 1-го
// числа: без недели запаса полгода «не набиралось» бы никогда.
const GRACE_DAYS = 7;

export function idleClass(before: string, asOf: string): IdleClass {
  const end = Date.parse(asOf) + GRACE_DAYS * 86_400_000;
  const [y, m, d] = before.split("-").map(Number);
  const lasted = (months: number) => Date.UTC(y, m - 1 + months, d) <= end;
  return lasted(DEAD_MONTHS) ? "dead" : lasted(SLOW_MONTHS) ? "slow" : "recent";
}

/** Товар относим по самой старой партии. */
export const itemClass = (it: IdleItem, asOf: string): IdleClass => idleClass(oldest(it), asOf);
