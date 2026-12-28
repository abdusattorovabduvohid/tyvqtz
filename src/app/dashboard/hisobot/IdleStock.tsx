"use client";

import { useMemo, useState } from "react";
import { Text } from "@mantine/core";
import { useI18n } from "@/components/I18nProvider";
import { idleQty, oldest, sinceMonth, type IdleStock as Data } from "@/lib/idle-stock";
import { GridTable, Stats, Toolbar, type StockView } from "./StockKit";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
// Самый старый срок — красный, следующие — янтарные.
const tone = (i: number) => (i === 0 ? "#b42318" : "#b45309");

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
  const [only, setOnly] = useState<string | null>(null);
  const [view, setView] = useState<StockView>("compact");
  const since = (iso: string) => {
    const s = t("idle.since", { month: sinceMonth(iso, data.asOf, lang) });
    return s[0].toUpperCase() + s.slice(1); // по-узбекски строка начинается с месяца
  };

  const items = useMemo(
    () => [...data.items].sort((a, b) => oldest(a).localeCompare(oldest(b)) || a.name.localeCompare(b.name, "ru")),
    [data]
  );
  const terms = [...new Set(items.map(oldest))].sort();
  const dates = [...new Set(items.flatMap((it) => it.lots.map((l) => l.before)))].sort();

  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  const shown = items.filter(
    (it) => (!only || oldest(it) === only) && (!q || it.name.toLowerCase().includes(q) || it.code.includes(q))
  );

  return (
    <section className="stk-panel">
      <Stats
        items={[
          { key: "all", value: items.length, label: t("idle.all") },
          ...terms.map((d, i) => ({
            key: d, value: items.filter((it) => oldest(it) === d).length, label: since(d), color: tone(i),
          })),
        ]}
        value={only ?? "all"}
        onChange={(k) => setOnly(k === "all" || k === only ? null : k)}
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
            // по колонке на срок: сколько не двигается с июля, сколько — с октября
            ...dates.map((d) => ({ label: since(d), numeric: true, strong: true })),
            { label: t("grid.store"), numeric: true },
          ]}
          rows={shown.map((it) => ({
            key: `${it.code}|${it.unit}`,
            cells: [
              it.code, it.name, it.unit,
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
            <span>{t("idle.state")}</span>
            <span>{t("idle.qty")}</span>
            <span>{t("grid.store")}</span>
          </div>
          {shown.map((it) => (
            <div key={`${it.code}|${it.unit}`} className="stk-row">
              <span className="stk-row__code">{it.code}</span>
              <span className="stk-row__name">{it.name}</span>
              <span className="stk-row__where">
                <i style={{ background: tone(terms.indexOf(oldest(it))) }} />
                {/* Партии разного возраста — иначе весь остаток выглядел бы старым */}
                {it.lots.length > 1
                  ? it.lots.map((l) => `${since(l.before)}: ${fmt.format(l.qty)}`).join(", ")
                  : since(oldest(it))}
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
