"use client";

import { useMemo, useState } from "react";
import { Text, TextInput } from "@mantine/core";
import { IconSearch } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import { idleQty, oldest, sinceMonth, type IdleItem, type IdleStock as Data } from "@/lib/idle-stock";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });

/**
 * Товары, которые лежат на складе без движения. Группы — по сроку, самые
 * залежавшиеся сверху. Сумм здесь нет намеренно: нужен сам товар.
 * Вид — в globals.css (.idle-*).
 */
export function IdleStock({ stores }: { stores: Data[] }) {
  const { t, lang } = useI18n();
  const [place, setPlace] = useState(stores[0].place);
  // После загрузки нового файла выбранного склада может уже не быть.
  const data = stores.find((d) => d.place === place) ?? stores[0];
  const since = (iso: string) => t("idle.since", { month: sinceMonth(iso, data.asOf, lang) });
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<string | null>(null);

  const groups = useMemo(() => {
    const by = new Map<string, IdleItem[]>();
    for (const it of data.items) {
      const k = oldest(it);
      by.set(k, [...(by.get(k) ?? []), it]);
    }
    return [...by.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([before, items]) => ({
        before,
        items: items.sort((a, b) => a.name.localeCompare(b.name, "ru")),
      }));
  }, [data]);

  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  const shown = groups
    .filter((g) => !only || g.before === only)
    .map((g) => ({
      ...g,
      items: q ? g.items.filter((i) => i.name.toLowerCase().includes(q) || i.code.includes(q)) : g.items,
    }))
    .filter((g) => g.items.length > 0);

  // Самый старый срок — тёмно-красный, следующий — янтарный.
  const tone = (before: string) => (before === groups[0]?.before ? "old" : "mid");

  return (
    <div>
      <div className="place-tabs" role="group" aria-label={t("hisobot.places")}>
        {stores.map((d) => (
          <button
            key={d.place}
            type="button"
            className="place-tab"
            aria-pressed={d === data}
            onClick={() => { setPlace(d.place); setOnly(null); }}
          >
            <span>{d.place || t("all.noPlace")}</span>
            <span className="place-tab__count">{d.items.length}</span>
          </button>
        ))}
      </div>

      <div className="idle-tiles" role="group" aria-label={t("idle.filter")}>
        <button type="button" className="idle-tile" aria-pressed={only === null} onClick={() => setOnly(null)}>
          <b>{data.items.length}</b>
          <span>{t("idle.all")}</span>
        </button>
        {groups.map((g) => (
          <button
            key={g.before}
            type="button"
            className="idle-tile"
            data-tone={tone(g.before)}
            aria-pressed={only === g.before}
            onClick={() => setOnly((cur) => (cur === g.before ? null : g.before))}
          >
            <b>{g.items.length}</b>
            <span>{since(g.before)}</span>
          </button>
        ))}
      </div>

      <TextInput
        aria-label={t("hisobot.search")}
        placeholder={t("hisobot.search")}
        leftSection={<IconSearch size={16} />}
        value={query}
        onChange={(e) => setQuery(e.currentTarget.value)}
        size="md"
        mb="md"
      />

      {shown.map((g) => (
        <section key={g.before} className="idle-group" data-tone={tone(g.before)}>
          <header className="idle-group__head">
            <h3>{t("idle.group", { month: sinceMonth(g.before, data.asOf, lang) })}</h3>
            <span>{t("idle.count", { n: g.items.length })}</span>
          </header>
          <ul className="idle-list">
            {g.items.map((it) => (
              <Row key={`${it.code}|${it.unit}`} it={it} since={since} />
            ))}
          </ul>
        </section>
      ))}
      {shown.length === 0 && (
        <Text c="dimmed" ta="center" py="xl">{t("hisobot.notFound")}</Text>
      )}

      <Text size="xs" c="dimmed" mt="md">{t("idle.note")}</Text>
    </div>
  );
}

function Row({ it, since }: { it: IdleItem; since: (iso: string) => string }) {
  const { t } = useI18n();
  const qty = idleQty(it);
  const num = (n: number) => `${fmt.format(n)} ${it.unit}`;
  return (
    <li className="idle-row">
      <div className="idle-row__name">
        <strong>{it.name}</strong>
        <small>{it.code}</small>
        {/* Партии разного возраста — иначе весь остаток выглядел бы старым */}
        {it.lots.length > 1 && (
          <small>
            {it.lots.map((l) => `${num(l.qty)} — ${since(l.before).toLowerCase()}`).join(" · ")}
          </small>
        )}
        {it.store > qty && <small>{t("idle.ofStore", { v: num(it.store) })}</small>}
      </div>
      <div className="idle-row__qty">
        {fmt.format(qty)} <small>{it.unit}</small>
      </div>
    </li>
  );
}
