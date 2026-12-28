"use client";

import { useMemo, useState } from "react";
import { Text } from "@mantine/core";
import { useI18n } from "@/components/I18nProvider";
import {
  DEAD_MONTHS, idleQty, itemClass, oldest, SLOW_MONTHS, sinceMonth, type IdleClass, type IdleStock as Data,
} from "@/lib/idle-stock";
import { GridTable, Stats, Toolbar, useCascade, type StockView } from "./StockKit";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
const TONE: Record<IdleClass, string> = { dead: "#b42318", slow: "#b45309", recent: "#64748b" };

/**
 * Товары, которые лежат на складе без движения; самые залежавшиеся сверху.
 * Сумм здесь нет намеренно: нужен сам товар.
 */
export function IdleStock({ stores }: { stores: Data[] }) {
  const { t, lang } = useI18n();
  const [place, setPlace] = useState(stores[0].place);
  // После загрузки нового файла выбранного склада может уже не быть.
  const data = stores.find((d) => d.place === place) ?? stores[0];
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<IdleClass | null>(null);
  const panel = useCascade(only ?? "all");
  const [view, setView] = useState<StockView>("compact");
  const since = (iso: string) => {
    const s = t("idle.since", { month: sinceMonth(iso, data.asOf, lang) });
    return s[0].toUpperCase() + s.slice(1); // по-узбекски строка начинается с месяца
  };

  const items = useMemo(
    () => [...data.items].sort((a, b) => oldest(a).localeCompare(oldest(b)) || a.name.localeCompare(b.name, "ru")),
    [data]
  );
  const kind = (it: (typeof items)[number]) => itemClass(it, data.asOf);
  const count = (c: IdleClass) => items.filter((it) => kind(it) === c).length;
  const dates = [...new Set(items.flatMap((it) => it.lots.map((l) => l.before)))].sort();

  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  const shown = items.filter(
    (it) => (!only || kind(it) === only) && (!q || it.name.toLowerCase().includes(q) || it.code.includes(q))
  );

  return (
    <section className="stk-panel" ref={panel}>
      <Stats
        items={[
          { key: "all", value: items.length, label: t("idle.all") },
          {
            key: "dead", value: count("dead"), color: TONE.dead,
            label: t("idle.dead"), hint: t("idle.hint", { n: DEAD_MONTHS }),
          },
          {
            key: "slow", value: count("slow"), color: TONE.slow,
            label: t("idle.slow"), hint: t("idle.hint", { n: SLOW_MONTHS }),
          },
          // отчёт короче трёх месяцев — такие товары не теряем
          ...(count("recent") ? [{ key: "recent", value: count("recent"), color: TONE.recent, label: t("idle.recent") }] : []),
        ]}
        value={only ?? "all"}
        onChange={(k) => setOnly(k === "all" || k === only ? null : (k as IdleClass))}
      />
      <Toolbar
        query={query}
        onQuery={setQuery}
        places={stores.map((d) => ({
          key: d.place, name: d.place || t("all.noPlace"), kind: "warehouse", count: d.items.length,
        }))}
        place={data.place}
        onPlace={(k) => { setPlace(k ?? stores[0].place); setOnly(null); }}
        view={view}
        onView={setView}
        found={q ? shown.length : null}
      />

      {shown.length === 0 ? (
        <Text c="dimmed" ta="center" py="xl">{t("hisobot.notFound")}</Text>
      ) : view === "full" ? (
        <GridTable
          columns={[
            { label: t("grid.code"), meta: true },
            { label: t("hisobot.col.item"), name: true },
            { label: t("grid.unit"), meta: true },
            { label: t("idle.class") },
            // по колонке на срок: сколько не двигается с июля, сколько — с октября
            ...dates.map((d) => ({ label: since(d), numeric: true, strong: true })),
            { label: t("grid.store"), numeric: true },
          ]}
          rows={shown.map((it) => ({
            key: `${it.code}|${it.unit}`,
            cells: [
              it.code, it.name, it.unit, t(`idle.${kind(it)}`),
              ...dates.map((d) => {
                const lot = it.lots.find((l) => l.before === d);
                return lot ? fmt.format(lot.qty) : "";
              }),
              it.store ? fmt.format(it.store) : "",
            ],
          }))}
        />
      ) : (
        <div className="stk-list stk-list--idle">
          <div className="stk-head" aria-hidden="true">
            <span>{t("grid.code")}</span>
            <span>{t("hisobot.col.item")}</span>
            <span>{t("idle.class")}</span>
            <span>{t("idle.qty")}</span>
            <span>{t("grid.store")}</span>
          </div>
          {shown.map((it) => (
            <div key={`${it.code}|${it.unit}`} className="stk-row">
              <span className="stk-row__code">{it.code}</span>
              <span className="stk-row__name">{it.name}</span>
              <span className="stk-row__where">
                <i style={{ background: TONE[kind(it)] }} />
                <span>
                  <b style={{ color: TONE[kind(it)] }}>{t(`idle.${kind(it)}`)}</b>
                  {/* Партии разного возраста — иначе весь остаток выглядел бы старым */}
                  <small>
                    {it.lots.length > 1
                      ? it.lots.map((l) => `${since(l.before)}: ${fmt.format(l.qty)}`).join(", ")
                      : since(oldest(it))}
                  </small>
                </span>
              </span>
              <span className="stk-row__qty"><span><b>{fmt.format(idleQty(it))}</b> {it.unit}</span></span>
              <span className="stk-row__store">{it.store ? `${fmt.format(it.store)} ${it.unit}` : "—"}</span>
            </div>
          ))}
        </div>
      )}
      <p className="stk-note">{t("idle.note")}</p>
    </section>
  );
}
