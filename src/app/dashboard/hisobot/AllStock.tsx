"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button, SegmentedControl, Text, TextInput, UnstyledButton } from "@mantine/core";
import { IconArrowLeft, IconChevronDown, IconSearch } from "@tabler/icons-react";
import { useI18n } from "@/components/I18nProvider";
import { amounts, type AllItem, type AllStock as Data } from "@/lib/all-stock";
import type { PlaceKind } from "@/lib/stock";
import { calmMotion } from "@/components/useCountUp";
import { morph, PlaceCards } from "./PlaceCards";
import { GridTable, Toolbar, type GridColumn, type PlaceOption, type StockView } from "./StockKit";

const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
// Тысячи строк сразу телефон рисует секундами — добавляем порциями.
const STEP = 100;
const KINDS: PlaceKind[] = ["warehouse", "workshops", "other"];

// Что открыто: карточки складов, весь список или один склад. Лежит в адресе
// (?joy=…), чтобы кнопка «Назад» возвращала к карточкам, а не уводила с сайта.
const LIST = "hammasi";
const readPlace = () => new URL(window.location.href).searchParams.get("joy");

/** Перетекание карточки в таблицу; где браузер не умеет — просто смена. */
function transition(update: () => void) {
  const doc = document as Document & {
    startViewTransition?: (f: () => void) => Record<"ready" | "finished", Promise<void>>;
  };
  if (!doc.startViewTransition || calmMotion()) return update();
  const vt = doc.startViewTransition(() => flushSync(update));
  // прервали новым нажатием — не ошибка
  vt.ready.catch(() => {});
  vt.finished.catch(() => {});
}

/** Все товары завода: сначала склады карточками, внутри — товары. */
export function AllStock({ data, idle }: { data: Data; idle: Map<string, number> }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<PlaceKind>("warehouse");
  const [joy, setJoy] = useState<string | null>(null);
  // Какая карточка раскрывается (или в какую сворачиваемся); undefined — никакая.
  const [from, setFrom] = useState<string | undefined>();
  const [still, setStill] = useState(false);
  const joyNow = useRef<string | null>(null);
  const [view, setView] = useState<StockView>("compact");
  const [limit, setLimit] = useState(STEP);

  useEffect(() => {
    joyNow.current = readPlace();
    setJoy(joyNow.current);
    const back = () => show(readPlace());
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  /** Сменить открытый склад; только сеттеры и ref — от рендера не зависит. */
  function show(next: string | null, top = false) {
    const apply = () => {
      joyNow.current = next;
      setJoy(next);
      setQuery("");
      setLimit(STEP);
      setStill(true);
    };
    const card = next ?? joyNow.current ?? undefined;
    if (next === joyNow.current) return apply();
    flushSync(() => setFrom(card));
    transition(() => {
      flushSync(apply);
      if (top) window.scrollTo({ top: 0 });
    });
  }

  const go = (next: string | null) => {
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("joy", next);
    else url.searchParams.delete("joy");
    window.history.pushState(null, "", url);
    show(next, true);
  };

  const places = useMemo<PlaceOption[]>(() => {
    const n = new Map<number, number>();
    for (const it of data.items) for (const p of new Set(it.where.map((w) => w[0]))) n.set(p, (n.get(p) ?? 0) + 1);
    return data.places
      .map((p, i) => ({ key: String(i), name: p.name || t("all.noPlace"), kind: p.kind, count: n.get(i) ?? 0 }))
      .filter((p) => p.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [data, t]);

  // В адресе — имя склада, а не номер: в новом отчёте номера будут другие.
  const picked = joy && joy !== LIST ? places.find((p) => p.name === joy) ?? null : null;
  const place = picked?.key ?? null;
  // Поиск с карточек ищет по всему заводу и сразу показывает товары.
  const cards = !picked && joy !== LIST && !query.trim();
  const here = (w: AllItem["where"][number]) => place === null || String(w[0]) === place;

  const shown = useMemo(() => {
    const q = query.trim().replace(/\s+/g, " ").toLowerCase();
    return data.items
      .filter((it) => place === null || it.where.some((w) => String(w[0]) === place))
      .filter((it) => !q || it.name.toLowerCase().includes(q) || it.code.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  }, [data, place, query]);

  const visible = shown.slice(0, limit);
  const rest = shown.length - visible.length;

  const search = (v: string) => {
    setQuery(v);
    setLimit(STEP);
    setStill(true);
  };

  if (cards) {
    return (
      <div>
        <div className="pc-bar">
          <TextInput
            className="pc-bar__search"
            size="md"
            aria-label={t("all.search")}
            placeholder={t("all.search")}
            leftSection={<IconSearch size={18} />}
            value={query}
            onChange={(e) => search(e.currentTarget.value)}
          />
          <SegmentedControl
            size="md"
            value={kind}
            onChange={(v) => { setKind(v as PlaceKind); setStill(false); }}
            data={KINDS.map((k) => ({
              value: k, label: `${t(`place.${k}`)} ${places.filter((p) => p.kind === k).length}`,
            }))}
          />
        </div>
        <PlaceCards
          places={places.filter((p) => p.kind === kind)}
          total={data.items.length}
          idle={idle}
          still={still}
          from={from === LIST ? null : places.find((p) => p.name === from)?.key}
          onOpen={(key) => go(key === null ? LIST : places.find((p) => p.key === key)!.name)}
        />
      </div>
    );
  }

  return (
    <section className="stk-panel" style={morph(!!joy)}>
      <header className="stk-title">
        <Button
          variant="light"
          leftSection={<IconArrowLeft size={17} />}
          onClick={() => (joy ? go(null) : search(""))}
        >
          {t("all.back")}
        </Button>
        <h3>{picked ? picked.name : joy === LIST ? t("all.list") : t("all.results")}</h3>
        <span><b>{fmt.format(shown.length)}</b> {t("all.goods")}</span>
      </header>
      <Toolbar
        autoFocus={!joy}
        query={query}
        onQuery={search}
        places={[]}
        place={null}
        onPlace={() => {}}
        view={view}
        onView={setView}
        found={null}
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
          {spots.length > 0
            ? <span>{nameOf(first)}</span>
            : <span className="stk-out">{t("hisobot.status.out")}</span>}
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
    { label: t("grid.code"), meta: true },
    { label: t("hisobot.col.item"), name: true },
    { label: t("grid.unit"), meta: true },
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
