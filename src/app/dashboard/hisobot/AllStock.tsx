"use client";

import { useMemo, useState } from "react";
import { Button, Text, TextInput } from "@mantine/core";
import { IconChevronDown, IconSearch } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import { amounts, type AllItem, type AllStock as Data } from "@/lib/all-stock";
import { WORKSHOPS_KEY } from "@/lib/stock";
import { PlaceTabs, type PlaceTab } from "./PlaceTabs";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
// Тысячи строк сразу телефон рисует секундами — добавляем порциями.
const STEP = 100;

/** Все товары завода: где и сколько. Вид — в globals.css (.idle-*, .all-*). */
export function AllStock({ data }: { data: Data }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [place, setPlace] = useState<string | null>(null);
  const [limit, setLimit] = useState(STEP);

  // Все цеха — одной кнопкой, как на странице контроля запасов.
  const keyOf = (p: number) =>
    data.places[p].kind === "workshops" ? WORKSHOPS_KEY : String(p);

  const tabs = useMemo<PlaceTab[]>(() => {
    const count = new Map<string, number>();
    for (const it of data.items) {
      for (const k of new Set(it.where.map((w) => keyOf(w[0])))) count.set(k, (count.get(k) ?? 0) + 1);
    }
    const out = data.places.flatMap<PlaceTab>((p, i) => {
      if (p.kind === "workshops") return [];
      const name = p.name || t("all.noPlace");
      const short = name.replace(/\s*склад\s*/i, " ").replace(/\s+/g, " ").trim();
      return [{
        key: String(i), col: i, name, kind: p.kind,
        short: short.length > 24 ? short.slice(0, 23).trimEnd() + "…" : short,
        count: count.get(String(i)) ?? 0,
      }];
    });
    out.push({
      key: WORKSHOPS_KEY, col: -1, name: "", short: "", kind: "workshops",
      count: count.get(WORKSHOPS_KEY) ?? 0,
    });
    return out.sort((a, b) => b.count - a.count);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, t]);

  const shown = useMemo(() => {
    const q = query.trim().replace(/\s+/g, " ").toLowerCase();
    return data.items
      .filter((it) => !place || it.where.some((w) => keyOf(w[0]) === place))
      .filter((it) => !q || it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, place, query]);

  const rest = shown.length - limit;

  return (
    <div>
      <div className="all-total">
        <b>{fmt.format(data.items.length)}</b>
        <span>{t("all.total")}</span>
      </div>

      <PlaceTabs
        places={tabs}
        value={place}
        total={data.items.length}
        onChange={(k) => { setPlace(k); setLimit(STEP); }}
        t={t}
      />

      <TextInput
        aria-label={t("hisobot.search")}
        placeholder={t("hisobot.search")}
        leftSection={<IconSearch size={16} />}
        value={query}
        onChange={(e) => { setQuery(e.currentTarget.value); setLimit(STEP); }}
        size="md"
        mb="md"
      />

      {shown.length > 0 ? (
        <section className="idle-group">
          <header className="idle-group__head">
            <h3>{t("hisobot.col.item")}</h3>
            <span>{t("idle.count", { n: fmt.format(shown.length) })}</span>
          </header>
          <ul className="idle-list">
            {shown.slice(0, limit).map((it) => (
              <Row
                key={it.code}
                it={it}
                data={data}
                here={place ? it.where.filter((w) => keyOf(w[0]) === place) : it.where}
              />
            ))}
          </ul>
        </section>
      ) : (
        <Text c="dimmed" ta="center" py="xl">{t("hisobot.notFound")}</Text>
      )}

      {rest > 0 && (
        <Button variant="default" fullWidth size="md" onClick={() => setLimit((n) => n + STEP)}>
          {t("all.more", { n: fmt.format(rest) })}
        </Button>
      )}
    </div>
  );
}

const text = (where: AllItem["where"]) =>
  amounts(where).map((a) => `${fmt.format(a.qty)} ${a.unit}`).join(" + ") || "0";

/** Товар; нажатие показывает, в каких складах и цехах он лежит. */
function Row({ it, here, data }: { it: AllItem; here: AllItem["where"]; data: Data }) {
  const { t } = useI18n();
  const byPlace = [...new Set(it.where.map((w) => w[0]))].map((p) => ({
    name: data.places[p].name || t("all.noPlace"),
    value: text(it.where.filter((w) => w[0] === p)),
  }));
  return (
    <li>
      <details className="all-row">
        <summary className="idle-row">
          <div className="idle-row__name">
            <strong>{it.name}</strong>
            <small>{it.code}</small>
          </div>
          <div className="idle-row__qty">{text(here)}</div>
          <IconChevronDown size={18} className="all-row__arrow" aria-hidden="true" />
        </summary>
        <dl className="all-where">
          {byPlace.length === 0 && <dt>{t("hisobot.nowhere")}</dt>}
          {byPlace.map((p) => (
            <div key={p.name}>
              <dt>{p.name}</dt>
              <dd>{p.value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  );
}
