"use client";

import { Group, SegmentedControl, Select, Text, TextInput, Tooltip } from "@mantine/core";
import { IconBuildingWarehouse, IconSearch } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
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

/** Показатели, они же фильтры: повторное нажатие снимает выбор. */
export function Stats({ items, value, onChange }: {
  items: Stat[]; value: string; onChange: (key: string) => void;
}) {
  return (
    <div className="stk-stats" data-n={items.length}>
      {items.map((s) => (
        <Tooltip key={s.key} label={s.hint} disabled={!s.hint} withArrow multiline w={280}>
          <button
            type="button"
            style={s.color ? ({ "--c": s.color } as React.CSSProperties) : undefined}
            aria-pressed={value === s.key} onClick={() => onChange(s.key)}
          >
            <span>
              {s.color && <i style={{ background: s.color }} />}
              {s.label}
            </span>
            <b>{s.value.toLocaleString("ru-RU")}</b>
          </button>
        </Tooltip>
      ))}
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
