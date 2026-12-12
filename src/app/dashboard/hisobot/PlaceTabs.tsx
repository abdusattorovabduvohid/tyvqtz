"use client";

import { useEffect, useRef } from "react";
import { Menu } from "@mantine/core";
import { IconCheck, IconChevronDown } from "@tabler/icons-react";
import type { Place } from "@/lib/stock";

export interface PlaceTab extends Place {
  /** Сколько позиций там лежит. */
  count: number;
}

type T = (key: string, params?: Record<string, string | number>) => string;

// Выбор места хранения: все склады, 40/1, 38… Склады — кнопками в порядке
// 1С, цеха — отдельной кнопкой, материально ответственные лица и прочее —
// в меню «Другие места», чтобы ряд не разрастался. Вид — в globals.css
// (.place-tabs): на компьютере ряд переносится, на телефоне прокручивается.
export function PlaceTabs({ places, value, total, onChange, t }: {
  places: PlaceTab[];
  value: string | null;
  total: number;
  onChange: (key: string | null) => void;
  t: T;
}) {
  const box = useRef<HTMLDivElement>(null);
  const main = places.filter((p) => p.kind === "warehouse");
  const shops = places.find((p) => p.kind === "workshops");
  const other = places.filter((p) => p.kind === "other");
  const otherSel = other.find((p) => p.key === value) ?? null;

  // На телефоне ряд прокручивается: выбранное место — в видимую часть
  // (например, когда страницу открыли по ссылке ?ombor=38).
  useEffect(() => {
    const el = box.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const cur = el.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (cur) el.scrollTo({ left: cur.offsetLeft - (el.clientWidth - cur.offsetWidth) / 2, behavior: "smooth" });
  }, [value]);

  return (
    <div ref={box} className="place-tabs" role="group" aria-label={t("hisobot.places")}>
      <Tab active={value === null} label={t("hisobot.place.all")} count={total} onClick={() => onChange(null)} />
      {main.map((p) => (
        <Tab
          key={p.key}
          active={value === p.key}
          label={p.short}
          title={p.name !== p.short ? p.name : undefined}
          count={p.count}
          onClick={() => onChange(p.key)}
        />
      ))}
      {shops && (
        <Tab
          active={value === shops.key}
          label={t("hisobot.col.workshops")}
          count={shops.count}
          onClick={() => onChange(shops.key)}
        />
      )}
      {other.length > 0 && (
        <Menu position="bottom-start" shadow="md" width={280} withinPortal>
          <Menu.Target>
            <button type="button" className="place-tab" aria-pressed={!!otherSel}>
              <span>{otherSel ? otherSel.short : t("hisobot.place.other")}</span>
              {otherSel && <span className="place-tab__count">{otherSel.count}</span>}
              <IconChevronDown size={14} style={{ marginLeft: -2, opacity: 0.7 }} />
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            {other.map((p) => (
              <Menu.Item
                key={p.key}
                onClick={() => onChange(p.key)}
                leftSection={
                  value === p.key ? <IconCheck size={14} /> : <span style={{ display: "inline-block", width: 14 }} />
                }
                rightSection={<span className="place-tab__count">{p.count}</span>}
              >
                {p.name}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
    </div>
  );
}

function Tab({ active, label, title, count, onClick }: {
  active: boolean; label: string; title?: string; count: number; onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={count === 0 ? "place-tab place-tab--empty" : "place-tab"}
      aria-pressed={active}
      title={title}
      onClick={onClick}
    >
      <span>{label}</span>
      <span className="place-tab__count">{count}</span>
    </button>
  );
}
