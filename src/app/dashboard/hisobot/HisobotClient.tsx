"use client";

import { Fragment, useMemo, useState } from "react";
import {
  Box,
  Card,
  Group,
  Stack,
  Table,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconChevronDown,
  IconClockPause,
  IconFileSpreadsheet,
  IconGauge,
  IconPackages,
} from "@tabler/icons-react";
import { Page } from "@/components/Page";
import { useI18n } from "@/components/I18nProvider";
import type { Cell, Dec, Report } from "@/lib/hisobot";
import { holds, isErr, placesOf, stockState, type Place, type StockState } from "@/lib/stock";
import { useCountUp } from "@/components/useCountUp";
import { TelegramLink, TelegramSend } from "./TelegramLink";
import { GridTable, Panel, Stats, Toolbar, usePick, useSlide, type StockView } from "./StockKit";
import { IdleStock } from "./IdleStock";
import { AllStock } from "./AllStock";
import { MaterialUpload } from "./MaterialUpload";
import type { AllStock as AllData } from "@/lib/all-stock";
import { dmy, itemClass, type IdleStock as IdleData } from "@/lib/idle-stock";

// Тысячи строк на слабом телефоне рисуются секундами. Показываем первые
// LIMIT, остальное — через поиск.
const LIMIT = 300;

// Строгая гамма, как у остальных страниц сайта (см. WagonStats): белые
// карточки, тонкие серые линии, цвет — только у того, что требует внимания.
const C = {
  text: "var(--mantine-color-text)",
  body: "var(--mantine-color-gray-7)",
  dim: "var(--mantine-color-dimmed)",
  line: "var(--mantine-color-gray-3)",
  lineSoft: "var(--mantine-color-gray-2)",
  soft: "var(--mantine-color-gray-0)",
  out: "#7f1d1d",
  low: "#dc2626",
  ok: "#0d9488",
  high: "#d97706",
  unknown: "#64748b",
};

// Что значит каждое состояние — см. stock.ts.
type Status = StockState;
type Filter = "all" | Status;
/** Разделы страницы; в адресе — ?bolim=… */
export type Section = "hammasi" | "nazorat" | "yotgan";

const STATUS_COLOR: Record<Status, string> = {
  out: C.out, low: C.low, ok: C.ok, high: C.high, none: C.unknown, unknown: C.unknown,
};
// Счётчики сводки; «без нормы» и «неизвестно» добавляются, только если есть.
const STATUSES: Status[] = ["out", "low", "ok", "high"];

const NUM: React.CSSProperties = { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

// ─── Форматирование ───

// Время всегда по Ташкенту, а не по часовому поясу того, кто рендерит:
// иначе сервер (UTC) и браузер нарисуют разное, и React ругнётся на гидрации.
const TZ = "Asia/Tashkent";
const dateTimeFmt = new Intl.DateTimeFormat("ru-RU", {
  timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

// Форматтеры на каждое число знаков — их немного (0…6), создаём один раз.
const numFmts = new Map<string, Intl.NumberFormat>();
function numFmt(dec: Dec): Intl.NumberFormat {
  const key = String(dec);
  let f = numFmts.get(key);
  if (!f) {
    f =
      dec === null
        ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 10 })
        : new Intl.NumberFormat("ru-RU", { minimumFractionDigits: dec, maximumFractionDigits: dec });
    numFmts.set(key, f);
  }
  return f;
}

/** Ячейка как в Excel: 7 884,59582 — столько знаков, сколько задал формат 1С. */
function show(v: Cell, dec: Dec = null): string {
  if (v === null) return "";
  return typeof v === "number" ? numFmt(dec).format(v) : v;
}

const shortFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
/** Число для краткого вида: без хвоста нулей; ошибка 1С — прочерк. */
function short(v: Cell): string {
  if (v === null) return "";
  return typeof v === "number" ? shortFmt.format(v) : isErr(v) ? "—" : v;
}

const num = (v: Cell) => (typeof v === "number" ? v : null);
const str = (v: Cell) => (v === null ? "" : String(v));
const maxDec = (a: Dec, b: Dec): Dec => (a === null || b === null ? null : Math.max(a, b));
const round = (n: number) => Math.round(n * 1e9) / 1e9;

// ─── Состояние запаса ───

// Правило общее с телеграмом (stock.ts).
const statusOf = (row: Cell[], r: Report["roles"]): Status => stockState(row[r.rest], row[r.min], row[r.max]);

type T = (key: string, params?: Record<string, string | number>) => string;

// ─── Страница ───

export function HisobotClient({ report, isToday, telegram, initialPlace, idle, all, initialSection, canUpload }: {
  report: Report | null;
  isToday: boolean;
  /**
   * null — бот на сервере не настроен, кнопки не показываем.
   * sendTo — скольким уйдёт сводка по кнопке «отправить»; null — кнопки нет
   * (она только у суперадмина).
   */
  telegram: { linked: boolean; sendTo: number | null } | null;
  /** Место хранения из адреса страницы (?ombor=…). */
  initialPlace: string | null;
  /** Залежавшиеся по складам; пусто — отчёта за период нет, вкладку не показываем. */
  idle: IdleData[];
  /** Все товары завода; null — полного отчёта нет, вкладку не показываем. */
  all: AllData | null;
  initialSection: Section;
  /** Кнопка загрузки файла 1С — только у суперадмина. */
  canUpload: boolean;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<StockView>(report?.isStock ? "compact" : "full");
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [section, setSection] = useState<Section>(initialSection);
  // Сервер ширины не знает и отдаёт оба вида; дальше рисуем один — сотни
  // строк дважды заметно тормозят фильтры.
  const phone = useMediaQuery("(max-width: 47.99em)", undefined, { getInitialValueInEffect: true });

  const statuses = useMemo<Status[]>(
    () => (report?.isStock ? report.rows.map((row) => statusOf(row, report.roles)) : []),
    [report]
  );

  // Места хранения со счётчиками позиций — для списка.
  const places = useMemo<(Place & { count: number })[]>(() => {
    if (!report?.isStock) return [];
    return placesOf(report).map((p) => ({
      ...p,
      count: report.rows.reduce((n, row) => n + (holds(row[p.col]) ? 1 : 0), 0),
    }));
  }, [report]);

  const [placeKey, setPlaceKey] = useState<string | null>(() =>
    initialPlace && places.some((p) => p.key === initialPlace) ? initialPlace : null
  );
  const place = places.find((p) => p.key === placeKey) ?? null;

  // Строки выбранного места: всё, что там лежит. Без выбора — весь отчёт.
  const scope = useMemo(() => {
    if (!report) return [];
    const out: number[] = [];
    report.rows.forEach((row, i) => {
      if (!place || holds(row[place.col])) out.push(i);
    });
    return out;
  }, [report, place]);

  const counts = useMemo(() => {
    const c: Record<Status, number> = { out: 0, low: 0, ok: 0, high: 0, none: 0, unknown: 0 };
    if (statuses.length) scope.forEach((i) => c[statuses[i]]++);
    return c;
  }, [scope, statuses]);

  // Индексы строк после фильтра и поиска — по ним же раскрытие и номера.
  const shown = useMemo(() => {
    if (!report) return [];
    const q = query.trim().replace(/\s+/g, " ").toLowerCase();
    return scope.filter((i) => {
      if (filter !== "all" && statuses[i] !== filter) return false;
      const row = report.rows[i];
      return !q || row.some((v) => v !== null && String(v).toLowerCase().includes(q));
    });
  }, [report, scope, statuses, query, filter]);

  if (!report) {
    return (
      <Page>
        <Header title={t("hisobot.title")} subtitle={t("hisobot.kicker")} />
        <Card p="xl" ta="center">
          <IconFileSpreadsheet size={40} color="var(--mantine-color-gray-5)" stroke={1.5} style={{ display: "block", margin: "0 auto" }} />
          <Text fw={600} mt="sm">{t("hisobot.empty")}</Text>
          <Text c="dimmed" size="sm" mt={4}>{t("hisobot.emptyHint")}</Text>
        </Card>
      </Page>
    );
  }

  const { roles } = report;
  const total = scope.length;
  const narrowing = filter !== "all" || query.trim() !== "";
  const visible = shown.slice(0, LIMIT);
  const rest = shown.length - visible.length;
  const asOf = new Date(report.fileModifiedAt ?? report.uploadedAt);
  const unitOf = (i: number) => (roles.unit >= 0 ? str(report.rows[i][roles.unit]) : "");
  const statusLabel = (s: Status) => t(`hisobot.status.${s}`);
  const placeLabel = place ? (place.kind === "workshops" ? t("hisobot.col.workshops") : place.short) : "";
  const emptyText = total === 0 ? t("hisobot.place.empty") : t("hisobot.notFound");
  const cols = place ? 8 : 7;

  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const pickFilter = (f: Filter) => setFilter((cur) => (cur === f && f !== "all" ? "all" : f));

  // Выбор места — в адрес страницы, чтобы он пережил обновление и его можно
  // было переслать ссылкой. replaceState, а не router: страница целиком
  // приходит с сервера, и перезапрашивать отчёт ради фильтра незачем.
  const pickPlace = (key: string | null) => {
    setPlaceKey(key);
    setOpen(new Set());
    const url = new URL(window.location.href);
    if (key) url.searchParams.set("ombor", key);
    else url.searchParams.delete("ombor");
    window.history.replaceState(window.history.state, "", url);
  };

  const pickSection = (next: Section) => {
    setSection(next);
    const url = new URL(window.location.href);
    url.searchParams.set("bolim", next);
    url.searchParams.delete("joy");
    window.history.replaceState(window.history.state, "", url);
  };
  const countOf = (s: Status) => statuses.filter((x) => x === s).length;
  const idleTotal = idle.reduce((n, d) => n + d.items.length, 0);
  const idleOf = (c: "dead" | "slow") =>
    idle.reduce((n, d) => n + d.items.filter((it) => itemClass(it, d.asOf) === c).length, 0);
  const tabs = [
    ...(all
      ? [{
          key: "hammasi" as const, Icon: IconPackages, n: all.items.length,
          label: t("all.title"), sub: t("tile.all"),
        }]
      : []),
    {
      key: "nazorat" as const, Icon: IconGauge, n: report.rows.length,
      label: t("hisobot.section.stock"), sub: t("tile.check", { out: countOf("out"), low: countOf("low") }),
    },
    ...(idle.length
      ? [{
          key: "yotgan" as const, Icon: IconClockPause, n: idleTotal,
          label: t("idle.title"), sub: t("tile.idle", { dead: idleOf("dead"), slow: idleOf("slow") }),
        }]
      : []),
  ];
  const sendTo = telegram?.sendTo ?? null;
  const upload = canUpload && <MaterialUpload tell={!!sendTo} />;
  const sections = tabs.length > 1 && (
    <SectionTiles tabs={tabs} section={section} onPick={pickSection} label={t("hisobot.title")} />
  );

  // У этих разделов своя дата: свежесть ежедневной проверки к ним не относится.
  if (all && section === "hammasi") {
    return (
      <Page>
        <Header title={t("hisobot.title")} subtitle={t("all.asOf", { date: dmy(all.asOf) })} action={
          <>
            {sendTo !== null && <TelegramSend recipients={sendTo} what="all" />}
            {upload}
          </>
        } />
        {sections}
        <AllStock data={all} idle={new Map(idle.map((d) => [d.place, d.items.length]))} />
      </Page>
    );
  }
  if (idle.length && section === "yotgan") {
    return (
      <Page>
        <Header
          title={t("hisobot.title")}
          subtitle={t("idle.asOf", { date: dmy(idle[0].asOf) })}
          action={
            <>
              {sendTo !== null && <TelegramSend recipients={sendTo} what="idle" />}
              {upload}
            </>
          }
        />
        {sections}
        <IdleStock stores={idle} />
      </Page>
    );
  }

  /** Общий остаток: число или прочерк, если 1С его не посчитала. */
  const restText = (i: number) => {
    const v = report.rows[i][roles.rest];
    return typeof v === "string" ? "—" : short(v ?? 0);
  };

  return (
    <Page>
      <Header
        title={t("hisobot.title")}
        subtitle={
          isToday
            ? t("hisobot.freshToday", { time: timeFmt.format(asOf) })
            : `${t("hisobot.staleTitle")}. ${t("hisobot.lastAt", { date: dateTimeFmt.format(asOf) })}`
        }
        dot={isToday ? C.ok : C.high}
        action={
          <>
            {report.isStock && telegram && <TelegramLink linked={telegram.linked} />}
            {report.isStock && telegram && telegram.sendTo !== null && <TelegramSend recipients={telegram.sendTo} what="check" />}
            {/* Полного отчёта ещё нет — вкладок тоже, а загрузить его откуда-то надо */}
            {!all && upload}
          </>
        }
      />
      {sections}

      <Panel filter={filter}>{(limit) => <>
        {report.isStock && (
          <Stats
            items={[
              { key: "all", value: total, label: place ? t("hisobot.kpi.inPlace") : t("hisobot.kpi.total") },
              ...STATUSES.map((s) => ({
                key: s, value: counts[s], label: t(`hisobot.kpi.${s}`), color: STATUS_COLOR[s],
              })),
              ...(counts.none > 0 || filter === "none"
                ? [{
                    key: "none", value: counts.none, label: t("hisobot.kpi.none"),
                    color: C.unknown, hint: t("hisobot.noneHint"),
                  }]
                : []),
              // 1С не смогла сложить разные единицы — показываем, только если такие есть
              ...(counts.unknown > 0 || filter === "unknown"
                ? [{
                    key: "unknown", value: counts.unknown, label: t("hisobot.kpi.unknown"),
                    color: C.unknown, hint: t("hisobot.unknownHint"),
                  }]
                : []),
            ]}
            value={filter}
            onChange={(k) => pickFilter(k as Filter)}
          />
        )}
        <Toolbar
          query={query}
          onQuery={setQuery}
          places={places.map((p) => ({
            key: p.key, kind: p.kind, count: p.count,
            name: p.kind === "workshops" ? t("hisobot.col.workshops") : p.name,
          }))}
          place={placeKey}
          onPlace={pickPlace}
          view={report.isStock ? view : undefined}
          onView={setView}
          found={query.trim() ? shown.length : null}
        />
        {/* Мин. и макс. в 1С — на всё предприятие, а не на склад: статус
            позиции на складе — по её общему остатку. Говорим это прямо,
            чтобы «мало» на 40/1 не читали как «мало на 40/1». */}
        {place && <p className="stk-note stk-note--top">{t("hisobot.place.note")}</p>}

      {report.isStock && view === "compact" ? (
        <>
          {/* Компьютер: таблица с раскрытием по складам */}
          {phone !== true && <Box visibleFrom="sm" className="stk-check">
              <Table
                stickyHeader
                stickyHeaderOffset="var(--app-shell-header-offset, 64px)"
                highlightOnHover
                verticalSpacing={10}
                horizontalSpacing="md"
                borderColor={C.lineSoft}
                fz="sm"
              >
                <Table.Thead>
                  <Table.Tr>
                    <Th w={56}>№</Th>
                    <Th>{t("hisobot.col.item")}</Th>
                    {place ? (
                      <>
                        <Th right>{placeLabel}</Th>
                        <Th right w={170}>{t("hisobot.col.restAll")}</Th>
                        <Th right>{t("hisobot.col.min")}</Th>
                        <Th right>{t("hisobot.col.max")}</Th>
                      </>
                    ) : (
                      <>
                        <Th right>{t("hisobot.col.min")}</Th>
                        <Th right>{t("hisobot.col.max")}</Th>
                        <Th right w={170}>{t("hisobot.col.rest")}</Th>
                      </>
                    )}
                    <Th>{t("hisobot.col.status")}</Th>
                    <Th w={40} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {visible.slice(0, limit).map((i) => {
                    const row = report.rows[i];
                    const s = statuses[i];
                    const isOpen = open.has(i);
                    const minCell = (
                      <Table.Td ta="right" c={C.body} style={NUM}>{short(row[roles.min])}</Table.Td>
                    );
                    const maxCell = (
                      <Table.Td ta="right" c={C.body} style={NUM}>{short(row[roles.max])}</Table.Td>
                    );
                    const restCell = (
                      <Table.Td ta="right">
                        <Text size="sm" fw={place ? 500 : 600} c={place ? C.body : undefined} style={NUM}>
                          {restText(i)}
                        </Text>
                        {s !== "unknown" && s !== "none" && !!(num(row[roles.min]) || num(row[roles.max])) && (
                          <Box mt={6} ml="auto" w={120}>
                            <Gauge
                              rest={num(row[roles.rest]) ?? 0}
                              min={num(row[roles.min])}
                              max={num(row[roles.max])}
                              status={s}
                            />
                          </Box>
                        )}
                      </Table.Td>
                    );
                    return (
                      <Fragment key={i}>
                        <Table.Tr onClick={() => toggle(i)} aria-expanded={isOpen} style={{ cursor: "pointer" }}>
                          <Table.Td c="dimmed" style={NUM}>{show(row[roles.num], 0)}</Table.Td>
                          <Table.Td style={{ minWidth: 260 }}>
                            <Text fz={15} fw={600} lh={1.35}>{show(row[roles.name])}</Text>
                            <Text size="xs" c="dimmed" mt={2}>
                              {[show(row[roles.code]), unitOf(i)].filter(Boolean).join(" · ")}
                            </Text>
                          </Table.Td>
                          {place ? (
                            <>
                              <Table.Td ta="right">
                                <Text size="sm" fw={700} style={NUM}>{short(row[place.col])}</Text>
                              </Table.Td>
                              {restCell}
                              {minCell}
                              {maxCell}
                            </>
                          ) : (
                            <>
                              {minCell}
                              {maxCell}
                              {restCell}
                            </>
                          )}
                          <Table.Td><StatusMark status={s} label={statusLabel(s)} hint={t(s === "none" ? "hisobot.noneHint" : "hisobot.unknownHint")} /></Table.Td>
                          <Table.Td>
                            <IconChevronDown
                              size={18}
                              color="var(--mantine-color-steel-6)"
                              aria-label={isOpen ? t("hisobot.collapse") : t("hisobot.expand")}
                              style={{ transition: "transform .15s", transform: isOpen ? "rotate(180deg)" : undefined }}
                            />
                          </Table.Td>
                        </Table.Tr>
                        {isOpen && (
                          <Table.Tr style={{ background: C.soft }}>
                            <Table.Td colSpan={cols} style={{ padding: "10px 16px 16px 72px" }}>
                              <Breakdown report={report} i={i} status={s} places={places} place={place} t={t} />
                            </Table.Td>
                          </Table.Tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {visible.length === 0 && <Empty colSpan={cols} text={emptyText} />}
                </Table.Tbody>
              </Table>
          </Box>}

          {/* Телефон: карточки вместо таблицы */}
          {phone !== false && <Stack hiddenFrom="sm" gap={0} className="stk-phone">
            {visible.slice(0, limit).map((i) => {
              const row = report.rows[i];
              const s = statuses[i];
              const isOpen = open.has(i);
              return (
                <Card
                  key={i}
                  p="sm"
                  shadow="none"
                  radius={0}
                  withBorder={false}
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => toggle(i)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(i);
                    }
                  }}
                  style={{ cursor: "pointer", borderTop: `1px solid ${C.lineSoft}` }}
                >
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Box style={{ minWidth: 0 }}>
                      <Text size="sm" fw={600} lh={1.35}>{show(row[roles.name])}</Text>
                      <Text size="xs" c="dimmed" mt={2}>
                        {["№ " + show(row[roles.num], 0), show(row[roles.code])].filter(Boolean).join(" · ")}
                      </Text>
                    </Box>
                    <StatusMark status={s} label={statusLabel(s)} hint={t(s === "none" ? "hisobot.noneHint" : "hisobot.unknownHint")} />
                  </Group>
                  <Group justify="space-between" align="flex-end" mt="sm" wrap="nowrap">
                    <Box style={{ minWidth: 0 }}>
                      <Text size="xs" c="dimmed" truncate>{place ? placeLabel : t("hisobot.col.rest")}</Text>
                      <Text fw={700} style={{ ...NUM, fontSize: 18 }}>
                        {place ? short(row[place.col]) : restText(i)}{" "}
                        <Text component="span" size="sm" fw={500} c="dimmed">{unitOf(i)}</Text>
                      </Text>
                    </Box>
                    <Box ta="right" style={{ flex: "none" }}>
                      {place && (
                        <Text size="xs" c={C.body} style={NUM}>
                          {t("hisobot.col.restAll")}: <b>{restText(i)}</b>
                        </Text>
                      )}
                      <Text size="xs" c={C.body} style={NUM}>
                        {t("hisobot.col.min")}: <b>{short(row[roles.min])}</b>
                      </Text>
                      <Text size="xs" c={C.body} style={NUM}>
                        {t("hisobot.col.max")}: <b>{short(row[roles.max])}</b>
                      </Text>
                    </Box>
                  </Group>
                  {s !== "unknown" && s !== "none" && !!(num(row[roles.min]) || num(row[roles.max])) && (
                    <Box mt={8}>
                      <Gauge
                        rest={num(row[roles.rest]) ?? 0}
                        min={num(row[roles.min])}
                        max={num(row[roles.max])}
                        status={s}
                      />
                    </Box>
                  )}
                  {/* Что карточка раскрывается, раньше никто не догадывался —
                      подсказки не было. */}
                  <Group gap={4} mt="sm" justify="center">
                    <Text size="xs" fw={700} c="steel.7">
                      {isOpen ? t("hisobot.collapse") : t("hisobot.expand")}
                    </Text>
                    <IconChevronDown
                      size={14}
                      color="var(--mantine-color-steel-7)"
                      style={{ transition: "transform .15s", transform: isOpen ? "rotate(180deg)" : undefined }}
                    />
                  </Group>
                  {isOpen && (
                    <Box mt="sm" pt="sm" style={{ borderTop: `1px solid ${C.lineSoft}` }}>
                      <Breakdown report={report} i={i} status={s} places={places} place={place} t={t} />
                    </Box>
                  )}
                </Card>
              );
            })}
            {visible.length === 0 && (
              <Text c="dimmed" ta="center" py="lg">{emptyText}</Text>
            )}
          </Stack>}
        </>
      ) : (
        <FullTable
          report={report}
          rows={visible.slice(0, limit)}
          narrowing={narrowing || !!place}
          mark={place?.col ?? -1}
          emptyText={emptyText}
        />
      )}

      {rest > 0 && (
        <Text size="sm" c="dimmed" py="sm" ta="center">
          {t("hisobot.more", { shown: visible.length, rest })}
        </Text>
      )}

      </>}</Panel>

      <Text size="xs" c="dimmed" mt="md" ta="right">
        {t("hisobot.source", { file: report.fileName, date: dateTimeFmt.format(new Date(report.uploadedAt)) })}
      </Text>
    </Page>
  );
}

// ─── Детали ───

interface Tab {
  key: Section;
  Icon: typeof IconGauge;
  n: number;
  label: string;
  sub: string;
}

/** Разделы страницы крупными плитками. */
function SectionTiles({ tabs, section, onPick, label: title }: {
  tabs: Tab[]; section: Section; onPick: (key: Section) => void; label: string;
}) {
  const [now, pick] = usePick(section, onPick);
  const { ref, box } = useSlide(now);
  return (
    <div className="stk-tiles" role="group" aria-label={title} ref={ref} data-slide={box ? "" : undefined}>
      {box && <i className="stk-tiles__pill" style={box} />}
      {tabs.map(({ key, Icon, n, label, sub }) => (
        <button key={key} type="button" data-key={key} aria-pressed={now === key} onClick={() => pick(key)}>
          <span className="stk-tiles__icon"><Icon size={24} /></span>
          <span className="stk-tiles__text">
            <TileNumber value={n} />
            <strong>{label}</strong>
            <small>{sub}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

/** Число раздела «набегает»; место под него занято сразу — подпись не ездит. */
function TileNumber({ value }: { value: number }) {
  const n = useCountUp(value);
  return <b style={{ minWidth: `${String(value).length}ch` }}>{n.toLocaleString("ru-RU")}</b>;
}

/** Шапка страницы: слева — раздел и дата данных, справа — действия. */
function Header({ title, subtitle, dot, action }: {
  title: string; subtitle: string; dot?: string; action?: React.ReactNode;
}) {
  return (
    <Group justify="space-between" align="center" mb="sm" gap="sm">
      <Stack gap={2} style={{ flex: "1 1 260px", minWidth: 0 }}>
        <Title order={2}>{title}</Title>
        <Group gap={7} wrap="nowrap">
          {dot && <Box style={{ width: 8, height: 8, borderRadius: 4, flex: "none", background: dot }} />}
          <Text c="gray.7" size="sm">{subtitle}</Text>
        </Group>
      </Stack>
      <Group gap="sm" className="stk-actions">{action}</Group>
    </Group>
  );
}

/** Статус позиции; у «неизвестно» — подсказка, почему. */
function StatusMark({ status, label, hint }: { status: Status; label: string; hint: string }) {
  const mark = (
    <Group gap={6} wrap="nowrap" style={{ flex: "none" }}>
      <Box style={{ width: 7, height: 7, borderRadius: 4, background: STATUS_COLOR[status], flex: "none" }} />
      <Text size="sm" fw={700} c={STATUS_COLOR[status]} style={{ whiteSpace: "nowrap" }}>{label}</Text>
    </Group>
  );
  if (status !== "unknown" && status !== "none") return mark;
  return (
    <Tooltip label={hint} withArrow multiline w={280}>
      {mark}
    </Tooltip>
  );
}

/** Полоса заполнения: остаток относительно максимума, риска — минимум. */
function Gauge({ rest, min, max, status }: {
  rest: number; min: number | null; max: number | null; status: Status;
}) {
  const scale = Math.max(max ?? 0, min ?? 0, rest) || 1;
  const fill = Math.min(100, (rest / scale) * 100);
  const minAt = min && min > 0 ? Math.min(100, (min / scale) * 100) : null;
  return (
    <Box style={{ position: "relative", height: 4, borderRadius: 2, background: C.lineSoft }}>
      <Box
        style={{
          position: "absolute", left: 0, top: 0, bottom: 0, width: `${fill}%`,
          borderRadius: 2, background: STATUS_COLOR[status],
        }}
      />
      {minAt !== null && (
        <Box
          style={{
            position: "absolute", left: `calc(${minAt}% - 0.5px)`, top: -2, bottom: -2,
            width: 1, background: "var(--mantine-color-gray-6)",
          }}
        />
      )}
    </Box>
  );
}

function Th({ children, right, w }: { children?: React.ReactNode; right?: boolean; w?: number }) {
  return (
    <Table.Th
      ta={right ? "right" : "left"}
      w={w}
      style={{
        background: C.soft,
        color: C.body,
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
        borderBottom: `1px solid ${C.line}`,
      }}
    >
      {children}
    </Table.Th>
  );
}

function Empty({ colSpan, text }: { colSpan: number; text: string }) {
  return (
    <Table.Tr>
      <Table.Td colSpan={colSpan}>
        <Text c="dimmed" ta="center" py="lg">{text}</Text>
      </Table.Td>
    </Table.Tr>
  );
}

/**
 * Раскрытая позиция: сколько не хватает и где лежит — по цехам и складам.
 * Выбранное место выделено. Ячейки с ошибкой 1С не показываем: четырнадцать
 * «ошибка конвертации» подряд ничего не сообщают — пояснение одно, сверху.
 */
function Breakdown({ report, i, status, places, place, t }: {
  report: Report; i: number; status: Status; places: Place[]; place: Place | null; t: T;
}) {
  const { roles } = report;
  const row = report.rows[i];
  const dec = report.dec[i];
  const unit = roles.unit >= 0 ? str(row[roles.unit]) : "";
  const rest = num(row[roles.rest]) ?? 0;
  const min = num(row[roles.min]);
  const max = num(row[roles.max]);

  // цеха — первыми, как в шапке отчёта; дальше склады в порядке 1С
  const where = [...places]
    .sort((a, b) => Number(b.kind === "workshops") - Number(a.kind === "workshops"))
    .filter((p) => holds(row[p.col]))
    .map((p) => ({
      key: p.key,
      label: p.kind === "workshops" ? t("hisobot.col.workshops") : p.name,
      value: show(row[p.col], dec[p.col]),
      active: p.key === place?.key,
    }));

  let gap: { text: string; color: string } | null = null;
  if (status === "unknown") {
    gap = { text: t("hisobot.unknownHint"), color: C.unknown };
  } else if ((status === "low" || status === "out") && min !== null && min > 0) {
    const d = maxDec(dec[roles.min], dec[roles.rest] ?? 0);
    gap = { text: t("hisobot.shortage", { v: show(round(min - rest), d), unit }), color: STATUS_COLOR[status] };
  } else if (status === "high" && max !== null) {
    const d = maxDec(dec[roles.max], dec[roles.rest]);
    gap = { text: t("hisobot.excess", { v: show(round(rest - max), d), unit }), color: C.high };
  }

  return (
    <Box>
      {gap && (
        <Text size="sm" fw={600} c={gap.color} mb="sm" style={NUM}>
          {gap.text}
        </Text>
      )}
      <Text size="xs" fw={600} c="dimmed" mb={6}>
        {t("hisobot.where")}
      </Text>
      {where.length === 0 ? (
        <Text size="sm" c={C.body}>{t("hisobot.nowhere")}</Text>
      ) : (
        <Group gap="lg" wrap="wrap" align="flex-start">
          {where.map((p) => (
            <Box key={p.key} pl={10} style={{ borderLeft: `2px solid ${p.active ? C.text : C.line}` }}>
              <Text size="xs" c={p.active ? C.text : "dimmed"} fw={p.active ? 600 : undefined} lh={1.3}>
                {p.label}
              </Text>
              <Text size="sm" fw={p.active ? 700 : 600} style={NUM}>
                {p.value}{" "}
                <Text component="span" size="xs" fw={500} c="dimmed">{unit}</Text>
              </Text>
            </Box>
          ))}
        </Group>
      )}
    </Box>
  );
}

/**
 * Таблица ровно как в 1С: все колонки, все склады, те же подписи и числа.
 * mark — колонка выбранного места, её слегка подсвечиваем.
 */
function FullTable({ report, rows, narrowing, mark, emptyText }: {
  report: Report; rows: number[]; narrowing: boolean; mark: number; emptyText: string;
}) {
  const { roles } = report;
  if (rows.length === 0) return <Text c="dimmed" ta="center" py="xl">{emptyText}</Text>;
  const line = (row: Cell[], dec: Dec[] | null) => row.map((v, c) => show(v, dec?.[c] ?? null));
  return (
    <GridTable
      columns={report.columns.map((label, c) => ({
        label,
        numeric: report.numeric[c],
        name: c === roles.name,
        meta: c === roles.num || c === roles.code || c === roles.unit,
        strong: c === roles.rest,
        zero: c === roles.rest,
        mark: c === mark,
      }))}
      rows={rows.map((i) => ({ key: String(i), cells: line(report.rows[i], report.dec[i]) }))}
      foot={report.total && !narrowing ? line(report.total, report.totalDec) : undefined}
    />
  );
}
