"use client";

import { useMemo, useState } from "react";
import { Text, UnstyledButton } from "@mantine/core";
import { IconChevronDown } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import { amounts, type AllItem, type AllStock as Data } from "@/lib/all-stock";
import type { PlaceKind } from "@/lib/stock";
import { GridTable, Stats, Toolbar, type GridColumn, type PlaceOption, type StockView } from "./StockKit";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
// Тысячи строк сразу телефон рисует секундами — добавляем порциями.
const STEP = 100;
const KINDS: PlaceKind[] = ["warehouse", "workshops", "other"];

/** Все товары завода: где и сколько. */
export function AllStock({ data }: { data: Data }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<PlaceKind | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const [view, setView] = useState<StockView>("compact");
  const [limit, setLimit] = useState(STEP);

  const places = useMemo<PlaceOption[]>(() => {
    const n = new Map<number, number>();
    for (const it of data.items) for (const p of new Set(it.where.map((w) => w[0]))) n.set(p, (n.get(p) ?? 0) + 1);
    return data.places
      .map((p, i) => ({ key: String(i), name: p.name || t("all.noPlace"), kind: p.kind, count: n.get(i) ?? 0 }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [data, t]);

  const byKind = useMemo(() => {
    const n: Record<PlaceKind, number> = { warehouse: 0, workshops: 0, other: 0 };
    for (const it of data.items) for (const k of new Set(it.where.map((w) => data.places[w[0]].kind))) n[k]++;
    return n;
  }, [data]);

  const here = (w: AllItem["where"][number]) =>
    place !== null ? String(w[0]) === place : !kind || data.places[w[0]].kind === kind;

  const shown = useMemo(() => {
    const q = query.trim().replace(/\s+/g, " ").toLowerCase();
    return data.items
      .filter((it) => (place === null && !kind) || it.where.some(here))
      .filter((it) => !q || it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, place, kind, query]);

  const visible = shown.slice(0, limit);
  const rest = shown.length - visible.length;

  return (
    <section className="stk-panel">
      <Stats
        items={[
          { key: "all", value: data.items.length, label: t("all.total") },
          ...KINDS.map((k) => ({ key: k, value: byKind[k], label: t(`all.in.${k}`) })),
        ]}
        value={place !== null ? "" : kind ?? "all"}
        onChange={(k) => {
          setKind(k === "all" || k === kind ? null : (k as PlaceKind));
          setPlace(null);
          setLimit(STEP);
        }}
      />
      <Toolbar
        query={query}
        onQuery={(v) => { setQuery(v); setLimit(STEP); }}
        places={places}
        place={place}
        onPlace={(k) => { setPlace(k); setKind(null); setLimit(STEP); }}
        view={view}
        onView={setView}
        found={query.trim() || place !== null ? shown.length : null}
      />

      {visible.length === 0 ? (
        <Text c="dimmed" ta="center" py="xl">{t("hisobot.notFound")}</Text>
      ) : view === "full" ? (
        <Grid items={visible} data={data} places={places} place={place} />
      ) : (
        <div className="stk-list stk-list--all">
          <div className="stk-head" aria-hidden="true">
            <span>{t("grid.code")}</span>
            <span>{t("hisobot.col.item")}</span>
            <span>{t("all.where")}</span>
            <span>{t("hisobot.col.rest")}</span>
            <span />
          </div>
          {visible.map((it) => <Row key={it.code} it={it} here={it.where.filter(here)} data={data} />)}
        </div>
      )}

      {rest > 0 && (
        <UnstyledButton className="stk-more" onClick={() => setLimit((n) => n + STEP)}>
          {t("all.more", { n: fmt.format(rest) })}
        </UnstyledButton>
      )}
    </section>
  );
}

/** «86 шт.»; в двух единицах — двумя строками: складывать их нельзя. */
function Qty({ where }: { where: AllItem["where"] }) {
  const list = amounts(where);
  if (!list.length) return <b>0</b>;
  return list.map((a) => (
    <span key={a.unit}><b>{fmt.format(a.qty)}</b> {a.unit}</span>
  ));
}

/** Товар; нажатие показывает, сколько его в каждом складе и цехе. */
function Row({ it, here, data }: { it: AllItem; here: AllItem["where"]; data: Data }) {
  const { t } = useI18n();
  const nameOf = (p: number) => data.places[p].name.replace(/\s*склад\s*/i, " ").trim() || t("all.noPlace");
  const spots = [...new Set(it.where.map((w) => w[0]))];
  const first = here.length ? here[0][0] : spots[0];
  return (
    <details>
      <summary className="stk-row">
        <span className="stk-row__code">{it.code}</span>
        <span className="stk-row__name">{it.name}</span>
        <span className="stk-row__where">
          {spots.length > 0 && <span>{nameOf(first)}</span>}
          {spots.length > 1 && <em>+{spots.length - 1}</em>}
        </span>
        <span className="stk-row__qty"><Qty where={here} /></span>
        <IconChevronDown size={16} className="stk-row__arrow" aria-hidden="true" />
      </summary>
      <dl className="stk-spots">
        {spots.length === 0 && <dt>{t("hisobot.nowhere")}</dt>}
        {spots.map((p) => (
          <div key={p}>
            <dt>{data.places[p].name || t("all.noPlace")}</dt>
            <dd><Qty where={it.where.filter((w) => w[0] === p)} /></dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

/**
 * Как таблица 1С: каждый склад — своя колонка, цеха и прочие места — по одной
 * общей. Товар в двух единицах — две строки: кг и шт. складывать нельзя.
 */
function Grid({ items, data, places, place }: {
  items: AllItem[]; data: Data; places: PlaceOption[]; place: string | null;
}) {
  const { t } = useI18n();
  // Выбранное место — первой колонкой: искать его справа не нужно.
  const picked = places.find((p) => p.key === place);
  const stores = places.filter((p) => p.kind === "warehouse" && p !== picked);
  const columns: GridColumn[] = [
    { label: t("grid.code") },
    { label: t("hisobot.col.item"), name: true },
    { label: t("grid.unit") },
    ...(picked ? [{ label: picked.name, numeric: true, strong: true, mark: true }] : []),
    { label: t("hisobot.col.restAll"), numeric: true, strong: true },
    { label: t("hisobot.col.workshops"), numeric: true },
    ...stores.map((p) => ({ label: p.name, numeric: true })),
    { label: t("place.other"), numeric: true },
  ];
  const rows = items.flatMap((it) => {
    const units = [...new Set(it.where.map((w) => w[1]))];
    return (units.length ? units : [""]).map((unit) => {
      const mine = it.where.filter((w) => w[1] === unit);
      const sum = (ok: (p: number) => boolean) => {
        const hit = mine.filter((w) => ok(w[0]));
        return hit.length ? fmt.format(hit.reduce((n, w) => n + w[2], 0)) : "";
      };
      return {
        key: `${it.code}|${unit}`,
        cells: [
          it.code, it.name, unit,
          ...(picked ? [sum((p) => String(p) === picked.key)] : []),
          sum(() => true) || "0",
          sum((p) => data.places[p].kind === "workshops"),
          ...stores.map((s) => sum((p) => String(p) === s.key)),
          sum((p) => data.places[p].kind === "other"),
        ],
      };
    });
  });
  return <GridTable columns={columns} rows={rows} />;
}
