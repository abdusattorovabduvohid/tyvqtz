// Все товары предприятия из «Материального отчёта» 1С — по всем складам и
// цехам. «Проверка запасов» знает только позиции с мин./макс. (их сотни), а
// товаров на заводе тысячи: общее число позиций берём отсюда.
// Файл попадает в клиентский бандл: серверных импортов тут быть не должно.

import type { PlaceKind } from "./stock";

export interface AllItem {
  code: string;
  name: string;
  /** Где лежит: [номер места в places, единица, количество]. */
  where: [number, string, number][];
}

export interface AllStock {
  /** На какую дату остаток (YYYY-MM-DD). */
  asOf: string;
  places: { name: string; kind: PlaceKind }[];
  items: AllItem[];
}

export interface Amount {
  unit: string;
  qty: number;
}

/** Остаток по единицам: килограммы со штуками не складываем. */
export function amounts(where: AllItem["where"]): Amount[] {
  const by = new Map<string, number>();
  for (const [, unit, qty] of where) by.set(unit, (by.get(unit) ?? 0) + qty);
  return [...by].map(([unit, qty]) => ({ unit, qty: Math.round(qty * 1e6) / 1e6 }));
}
