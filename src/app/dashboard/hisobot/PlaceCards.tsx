"use client";

import {
  IconBuildingFactory2, IconBuildingWarehouse, IconChevronRight, IconListDetails, IconUser,
} from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import type { PlaceKind } from "@/lib/stock";
import type { PlaceOption } from "./StockKit";

const ICON = { warehouse: IconBuildingWarehouse, workshops: IconBuildingFactory2, other: IconUser };

/**
 * Имя из 1С → крупный номер и пояснение: «40/1 склад (Покупные)» — 40/1 и
 * «Покупные», «ц31 (ФРР)» — «31-sex» и «ФРР». Без номера крупно идёт само имя.
 */
function split(name: string, kind: PlaceKind, shop: (n: string) => string): { big: string; small: string } {
  const m = /^(?:ц\s?)?(\d+(?:\/\d+)?)(?![\d.])\s*(.*)$/i.exec(name);
  if (!m || kind === "other") return { big: name, small: "" };
  const small = m[2]
    // только слово сразу после номера: в «Межцеховые» «цех» — часть имени
    .replace(/^(?:склад|цех)(?=[\s(]|$)/i, " ")
    .replace(/[()]/g, " ")
    .replace(/^[\s-]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return { big: kind === "workshops" ? shop(m[1]) : m[1], small };
}

/** Общее имя карточки и открытого склада: браузер сам перетекает одно в другое. */
export const morph = (on: boolean): React.CSSProperties => (on ? { viewTransitionName: "stk-place" } : {});

/** Склады карточками; первая — весь список. Вид — globals.css (.pc-*). */
export function PlaceCards({ places, total, idle, onOpen, from, still }: {
  places: PlaceOption[];
  total: number;
  /** Сколько залежавшихся по имени склада. */
  idle: Map<string, number>;
  onOpen: (key: string | null) => void;
  /** Карточка, которая превращается в открытый склад (null — «весь список»). */
  from?: string | null;
  /** Без выхода карточек: вернулись со склада, а не открыли раздел. */
  still?: boolean;
}) {
  const { t } = useI18n();
  const max = Math.max(1, ...places.map((p) => p.count));
  const n = (v: number) => v.toLocaleString("ru-RU");
  return (
    <div className="pc-grid" data-still={still ? "" : undefined}>
      <button type="button" className="pc pc--all" style={morph(from === null)} onClick={() => onOpen(null)}>
        <span className="pc__icon"><IconListDetails size={22} /></span>
        <span className="pc__name"><b>{t("all.list")}</b></span>
        <span className="pc__count"><b>{n(total)}</b> {t("all.goods")}</span>
        <IconChevronRight size={18} className="pc__go" aria-hidden="true" />
      </button>
      {places.map((p, i) => {
        const Icon = ICON[p.kind];
        const { big, small } = split(p.name, p.kind, (v) => t("all.shop", { n: v }));
        const lying = idle.get(p.name);
        return (
          <button key={p.key} type="button" className="pc" data-kind={p.kind} title={p.name}
            style={{ "--i": Math.min(i + 1, 12), ...morph(from === p.key) } as React.CSSProperties}
            onClick={() => onOpen(p.key)}
          >
            <span className="pc__icon"><Icon size={22} /></span>
            <span className="pc__name">
              <b className={big.length > 9 ? "long" : undefined}>{big}</b>
              {small && <small>{small}</small>}
            </span>
            <span className="pc__count">
              <b>{n(p.count)}</b> {t("all.goods")}
              {lying && (
                <em>{t("all.lying", { n: n(lying) })}</em>
              )}
            </span>
            <IconChevronRight size={18} className="pc__go" aria-hidden="true" />
            <i className="pc__bar" aria-hidden="true"><i style={{ width: `${Math.max(2, (p.count / max) * 100)}%` }} /></i>
          </button>
        );
      })}
    </div>
  );
}
