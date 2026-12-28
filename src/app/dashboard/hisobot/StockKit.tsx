"use client";

import { startTransition, useEffect, useLayoutEffect, useOptimistic, useRef, useState } from "react";
import { Group, SegmentedControl, Select, Text, TextInput, Tooltip } from "@mantine/core";
import { IconBuildingWarehouse, IconSearch } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import { calmMotion } from "@/components/useCountUp";
import type { PlaceKind } from "@/lib/stock";

// Общие части трёх разделов склада. Раскладка у всех одна: панель, в ней
// показатели → строка инструментов → таблица. Вид — globals.css (.stk-*).

export type StockView = "compact" | "full";

export interface Stat {
  key: string;
  value: number;
  label: string;
  color?: string;
  hint?: string;
}

/**
 * Выбор, который виден сразу, а тяжёлая таблица под ним рисуется отложенно:
 * иначе кнопка «залипает», пока не готовы сотни строк. shown — что показать
 * нажатым до ответа, если это не сам ключ (повторное нажатие снимает фильтр).
 */
export function usePick<K extends string>(value: K, onChange: (key: K) => void) {
  const [now, setNow] = useOptimistic(value);
  const pick = (key: K, shown: K = key) =>
    startTransition(() => {
      setNow(shown);
      onChange(key);
    });
  return [now, pick] as const;
}

/**
 * Подложка, которая переезжает под нажатую кнопку группы. Пока она не
 * измерена (сервер, первый кадр), кнопка красит себя сама: data-slide нет.
 * Двигаем через transform: он идёт плавно, даже пока рисуется большая таблица.
 */
export function useSlide(active: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<React.CSSProperties | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (jump = false) => {
      const b = el.querySelector<HTMLElement>('button[aria-pressed="true"]');
      setBox(b ? {
        transform: `translate(${b.offsetLeft}px, ${b.offsetTop}px)`, width: b.offsetWidth, height: b.offsetHeight,
        // Повернули телефон: переезд со старого места на миг вылез бы за экран.
        ...(jump && { transition: "none" }),
      } : null);
    };
    measure();
    let width = el.offsetWidth;
    const watch = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      measure(true);
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [active]);
  return { ref, box };
}

const ROWS = ".stk-list > *:not(.stk-head), .stk-check tbody > tr, .stk-grid tbody > tr, .stk-phone > *";

/**
 * После смены фильтра верхние строки выходят одна за другой. Анимируем то,
 * что уже нарисовано, а не пересоздаём таблицу: сотни строк — это долго.
 */
function useCascade(filter: string) {
  const ref = useRef<HTMLElement>(null);
  const prev = useRef(filter);
  useLayoutEffect(() => {
    if (prev.current === filter) return;
    prev.current = filter;
    if (!ref.current || calmMotion()) return;
    const rows: HTMLElement[] = [];
    for (const r of ref.current.querySelectorAll<HTMLElement>(ROWS)) {
      if (r.offsetParent) rows.push(r);
      if (rows.length === 14) break;
    }
    rows.forEach((r, i) =>
      r.animate(
        [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }],
        { duration: 320, delay: i * 30, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }
      )
    );
  }, [filter]);
  return ref;
}

const ENTER_MS = 1500;
/** Строк на первый экран — с запасом для высокого монитора. */
const FIRST_ROWS = 18;

/**
 * Панель раздела. Открыли раздел — показатели и строки выходят по очереди, как
 * карточки складов (globals.css, data-enter). Потом метка снимается: иначе
 * строки, вернувшиеся после фильтра или поиска, выезжали бы каждый раз заново.
 *
 * limit — сколько строк рисовать: сначала только видимые, остальные следом за
 * выходом. Сотни строк сразу — это почти секунда паузы после нажатия.
 */
export function Panel({ filter, children }: { filter: string; children: (limit: number) => React.ReactNode }) {
  const ref = useCascade(filter);
  const [enter, setEnter] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => startTransition(() => setEnter(false)), ENTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <section className="stk-panel" ref={ref} data-enter={enter ? "" : undefined}>
      {children(enter ? FIRST_ROWS : Infinity)}
    </section>
  );
}

/** Показатели, они же фильтры: повторное нажатие снимает выбор. */
export function Stats({ items, value, onChange }: {
  items: Stat[]; value: string; onChange: (key: string) => void;
}) {
  // Кнопка отвечает сразу, таблица перерисовывается следом (см. usePick).
  const [now, pick] = usePick(value, onChange);
  const { ref, box } = useSlide(now);
  const line = items.find((s) => s.key === now)?.color;
  return (
    <div className="stk-stats" data-n={items.length} ref={ref} data-slide={box ? "" : undefined}>
      {items.map((s) => (
        <Tooltip key={s.key} label={s.hint} disabled={!s.hint} withArrow multiline w={280}>
          <button
            type="button"
            style={s.color ? ({ "--c": s.color } as React.CSSProperties) : undefined}
            aria-pressed={now === s.key}
            onClick={() => pick(s.key, s.key === now ? items[0].key : s.key)}
          >
            <span>
              {s.color && <i style={{ background: s.color }} />}
              {s.label}
            </span>
            <b>{s.value.toLocaleString("ru-RU")}</b>
          </button>
        </Tooltip>
      ))}
      {box && <em className="stk-stats__line" style={{ ...box, ...(line && { "--c": line }) } as React.CSSProperties} />}
    </div>
  );
}

export interface PlaceOption {
  key: string;
  name: string;
  kind: PlaceKind;
  count: number;
}

const ALL = "*";

/** Поиск, выбор места и вид таблицы — одной строкой. */
export function Toolbar({ query, onQuery, places, place, onPlace, view, onView, found, autoFocus }: {
  query: string;
  onQuery: (v: string) => void;
  places: PlaceOption[];
  place: string | null;
  onPlace: (key: string | null) => void;
  view?: StockView;
  onView: (v: StockView) => void;
  /** Сколько нашлось; null — ничего не сужали, число и так в показателях. */
  found: number | null;
  /** Поле появилось посреди набора — курсор должен остаться в нём. */
  autoFocus?: boolean;
}) {
  const { t } = useI18n();
  const counts = new Map(places.map((p) => [p.key, p.count]));
  const groups = (["warehouse", "workshops", "other"] as const)
    .map((kind) => ({
      group: t(`place.${kind}`),
      items: places.filter((p) => p.kind === kind).map((p) => ({ value: p.key, label: p.name })),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="stk-bar">
      <TextInput
        className="stk-bar__search"
        autoFocus={autoFocus}
        aria-label={t("hisobot.search")}
        placeholder={t("hisobot.search")}
        leftSection={<IconSearch size={16} />}
        value={query}
        onChange={(e) => onQuery(e.currentTarget.value)}
      />
      {places.length > 1 && (
        <Select
          className="stk-bar__place"
          aria-label={t("hisobot.places")}
          leftSection={<IconBuildingWarehouse size={16} />}
          data={[{ value: ALL, label: t("place.all") }, ...groups]}
          value={place ?? ALL}
          onChange={(v) => onPlace(!v || v === ALL ? null : v)}
          allowDeselect={false}
          searchable
          nothingFoundMessage={t("hisobot.notFound")}
          maxDropdownHeight={380}
          comboboxProps={{ width: 320, position: "bottom-end", shadow: "md" }}
          renderOption={({ option }) => (
            <Group justify="space-between" wrap="nowrap" gap="md" flex={1}>
              <Text size="sm">{option.label}</Text>
              <Text size="xs" c="gray.7" style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}>
                {counts.get(option.value)?.toLocaleString("ru-RU")}
              </Text>
            </Group>
          )}
        />
      )}
      {view && (
        <SegmentedControl
          value={view}
          onChange={(v) => onView(v as StockView)}
          data={[
            { value: "compact", label: t("hisobot.view.compact") },
            { value: "full", label: t("hisobot.view.full") },
          ]}
        />
      )}
      {found !== null && (
        <span className="stk-bar__found" role="status">
          {t("stk.found", { n: found.toLocaleString("ru-RU") })}
        </span>
      )}
    </div>
  );
}

export interface GridColumn {
  label: string;
  /** Числа — вправо. */
  numeric?: boolean;
  /** Главная колонка: темнее и жирнее. */
  strong?: boolean;
  /** Выбранное место — слегка подсвечено. */
  mark?: boolean;
  /** Название товара: не уезжает при прокрутке вбок. */
  name?: boolean;
  /** Код и единица: на телефоне — мелко под названием, без подписи. */
  meta?: boolean;
  /** Пустая ячейка значит ноль — на телефоне так и пишем. */
  zero?: boolean;
}

/**
 * Таблица в духе 1С: шапка и название товара остаются на месте. На телефоне
 * строка складывается в карточку «колонка — значение» (.stk-cards), пустые
 * ячейки скрыты: вбок листать не нужно.
 */
export function GridTable({ columns, rows, foot }: {
  columns: GridColumn[];
  rows: { key: string; cells: string[] }[];
  /** Итог 1С последней строкой. */
  foot?: string[];
}) {
  const cls = (c: GridColumn) =>
    [c.numeric && "num", c.strong && "strong", c.mark && "mark", c.name && "name", c.meta && "meta", c.zero && "keep"].filter(Boolean).join(" ") || undefined;
  return (
    <div className="stk-grid stk-cards" tabIndex={0}>
      <table>
        <thead>
          <tr>{columns.map((c, i) => <th key={i} scope="col" className={cls(c)}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>{r.cells.map((v, i) => <td key={i} data-label={columns[i].label} className={cls(columns[i])}>{v}</td>)}</tr>
          ))}
        </tbody>
        {foot && (
          <tfoot>
            <tr>{foot.map((v, i) => <td key={i} data-label={columns[i].label} className={cls(columns[i])}>{v}</td>)}</tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
