// Общие правила отчёта склада — и для страницы (в браузере), и для
// телеграма, и для разбора файла. Без серверных импортов: файл попадает в
// клиентский бандл (из hisobot.ts берём только типы).

import type { Cell, ParsedReport, Roles } from "./hisobot";

// ─── «ошибка конвертации» ───

// Если позиция заведена в 1С в разных единицах (метры и килограммы), 1С не
// может сложить остатки и пишет вместо числа «ошибка конвертации». Это не
// ноль: на складе может лежать сколько угодно (так было 12.12: труба ВГП
// 15 мм — 2 224 на 38-м складе, а в «Остатке» — ошибка). Такую позицию
// показываем как «неизвестно» и не считаем закончившейся.
const ERR_RE = /ошибка\s+конвертации/i;
export const isErr = (v: Cell | undefined): boolean => typeof v === "string" && ERR_RE.test(v);

// ─── Состояние позиции ───

/**
 * out — остатка нет совсем (это «закончилось», а не «мало»); none — остаток
 * есть, но мин./макс. в 1С не заданы: ни «норма», ни «мало» сказать нельзя;
 * unknown — 1С не дала число.
 */
export type StockState = "unknown" | "out" | "low" | "ok" | "high" | "none";

/** Пустой остаток в 1С — ноль; текст вместо остатка — «неизвестно». */
export function stockState(rest: Cell, min: Cell, max: Cell): StockState {
  if (typeof rest === "string") return "unknown";
  const r = rest ?? 0;
  if (r <= 0) return "out";
  const lo = typeof min === "number" && min > 0 ? min : null;
  const hi = typeof max === "number" && max > 0 ? max : null;
  if (lo === null && hi === null) return "none";
  if (lo !== null && r < lo) return "low";
  if (hi !== null && r > hi) return "high";
  return "ok";
}

// ─── Колонки ───

/** Номера колонок по смыслу — по подписям шапки. */
export function rolesOf(columns: string[], group: boolean[]): Roles {
  const find = (re: RegExp, inGroup = false) =>
    columns.findIndex((c, i) => re.test(c) && group[i] === inGroup);
  return {
    num: find(/^№/),
    code: find(/^код$/i),
    name: find(/номенклатура|наименование/i),
    unit: find(/единица|ед\.?\s*изм/i),
    min: find(/минимальн/i),
    max: find(/максимальн/i),
    rest: find(/^остаток$/i),
    workshops: find(/цех/i),
    whTotal: find(/^итого$/i, true),
  };
}

const SEP = " · ";

/**
 * Подписи складов без мусора второго этажа шапки. Отчёты до 12.12.2026
 * сохранены со складами вида «40/1 склад (Покупные) · ошибка конвертации»
 * и «39 · Остаток склада»: 1С пишет во второй этаж шапки ошибку там, где
 * не смогла сложить единицы, — и разбор принял это за разные подписи. Из-за
 * этого не находилась колонка «Итого» (пустой столбец «На складах»).
 *
 * Чистим при чтении, а не в базе: старые выгрузки остаются как пришли.
 * Для свежих отчётов (разбор уже не склеивает ошибку) ничего не меняется.
 */
export function cleanReport<T extends ParsedReport>(r: T): T {
  if (!r.group.some(Boolean)) return r;
  let columns = r.columns.map((c, i) =>
    r.group[i] && c.includes(SEP) && isErr(c.slice(c.lastIndexOf(SEP) + SEP.length))
      ? c.slice(0, c.lastIndexOf(SEP))
      : c
  );
  // Тот же принцип, что в разборе: второй этаж, одинаковый у всех складов,
  // ничего не добавляет.
  const subs = new Set(
    columns
      .filter((c, i) => r.group[i] && c.includes(SEP))
      .map((c) => c.slice(c.lastIndexOf(SEP) + SEP.length))
  );
  if (subs.size === 1) {
    const [sub] = subs;
    columns = columns.map((c, i) => (r.group[i] && c.endsWith(SEP + sub) ? c.slice(0, -(SEP + sub).length) : c));
  }
  if (columns.every((c, i) => c === r.columns[i])) return r;

  // «ошибка конвертации» в колонке чисел — всё равно колонка чисел.
  const numeric = columns.map((_, c) => {
    const vals = r.rows.map((row) => row[c]).filter((v) => v !== null);
    return vals.length > 0 && vals.every((v) => typeof v === "number" || isErr(v));
  });
  return { ...r, columns, numeric, roles: rolesOf(columns, r.group) };
}

// ─── Места хранения ───

export type PlaceKind = "warehouse" | "workshops" | "other";

export interface Place {
  /** Ключ для адреса страницы (?ombor=…). */
  key: string;
  /** Номер колонки отчёта. */
  col: number;
  /** Как в 1С: «40/1 склад (Покупные)». */
  name: string;
  /** Короче, для кнопки: «40/1 (Покупные)». */
  short: string;
  kind: PlaceKind;
}

/** Ключ цехов в адресе — у них нет имени из 1С, только «Остаток в цехах». */
export const WORKSHOPS_KEY = "sex";

/**
 * Где лежит остаток: склады из разбивки отчёта (в порядке 1С) и цеха.
 * Складом считаем колонку, где есть слово «склад» или номер в начале
 * («38», «40/1 склад…»); остальное — материально ответственные лица и
 * прочее («Маматов Ж. 10409», «Компьтеры»).
 */
export function placesOf(r: Pick<ParsedReport, "columns" | "group" | "roles">): Place[] {
  const out: Place[] = [];
  r.columns.forEach((name, col) => {
    if (!r.group[col] || col === r.roles.whTotal) return;
    const short = name.replace(/\s*склад\s*/i, " ").replace(/\s+/g, " ").trim() || name;
    out.push({
      key: short,
      col,
      name,
      short,
      kind: /склад/i.test(name) || /^\d/.test(name) ? "warehouse" : "other",
    });
  });
  if (r.roles.workshops >= 0) {
    const name = r.columns[r.roles.workshops];
    out.push({ key: WORKSHOPS_KEY, col: r.roles.workshops, name, short: name, kind: "workshops" });
  }
  return out;
}

/** Лежит ли что-то по этой колонке: число, не ноль (минус в 1С — тоже остаток). */
export const holds = (v: Cell | undefined): boolean => typeof v === "number" && v !== 0;
