"use client";

import { Fragment, useMemo, useState } from "react";
import {
  Box,
  Button,
  Card,
  Group,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconChevronDown,
  IconFileSpreadsheet,
  IconSearch,
} from "@tabler/icons-react";
import { Page } from "@/components/Page";
import { useI18n } from "@/components/I18nProvider";
import type { Cell, Dec, Report } from "@/lib/hisobot";
import { holds, isErr, placesOf, stockState, type Place } from "@/lib/stock";
import { TelegramLink, TelegramSend } from "./TelegramLink";
import { PlaceTabs, type PlaceTab } from "./PlaceTabs";
import { IdleStock } from "./IdleStock";
import { AllStock } from "./AllStock";
import { MaterialUpload } from "./MaterialUpload";
import type { AllStock as AllData } from "@/lib/all-stock";
import { dmy, type IdleStock as IdleData } from "@/lib/idle-stock";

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
  low: "#dc2626",
  ok: "#0d9488",
  high: "#d97706",
  unknown: "#64748b",
  stale: "#b45309",
  // предупреждение об ошибке 1С — приглушённый янтарь, не тревожный красный
  warnBg: "#fffbeb",
  warnLine: "#fde68a",
  warnText: "#92400e",
};

// unknown — 1С вместо остатка написала «ошибка конвертации» (см. stock.ts).
type Status = "low" | "ok" | "high" | "unknown";
type Filter = "all" | Status;
type View = "compact" | "full";
/** Разделы страницы; в адресе — ?bolim=… */
export type Section = "hammasi" | "nazorat" | "yotgan";

const STATUS_COLOR: Record<Status, string> = { low: C.low, ok: C.ok, high: C.high, unknown: C.unknown };
// Счётчики сводки. «Неизвестно» — не счётчик, а отдельная плашка под ней.
const STATUSES: Status[] = ["low", "ok", "high"];
const BAR: Status[] = ["low", "ok", "high", "unknown"];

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

/** То же для сводных колонок: ошибку 1С вместо числа показываем прочерком. */
function showNum(v: Cell, dec: Dec = null): string {
  return isErr(v) ? "—" : show(v, dec);
}

const num = (v: Cell) => (typeof v === "number" ? v : null);
const str = (v: Cell) => (v === null ? "" : String(v));
const maxDec = (a: Dec, b: Dec): Dec => (a === null || b === null ? null : Math.max(a, b));
const round = (n: number) => Math.round(n * 1e9) / 1e9;

// ─── Состояние запаса ───

// Правило общее с телеграмом (stock.ts): пустой остаток — ноль, такая
// позиция тоже ниже минимума; ошибка 1С вместо остатка — «неизвестно».
function statusOf(row: Cell[], r: Report["roles"]): Status {
  const s = stockState(row[r.rest], row[r.min], row[r.max]);
  return s === "out" ? "low" : s;
}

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
  const [view, setView] = useState<View>(report?.isStock ? "compact" : "full");
  const [open, setOpen] = useState<Set<number>>(() => new Set());
  const [section, setSection] = useState<Section>(initialSection);

  const statuses = useMemo<Status[]>(
    () => (report?.isStock ? report.rows.map((row) => statusOf(row, report.roles)) : []),
    [report]
  );

  // Места хранения со счётчиками позиций — для ряда кнопок.
  const places = useMemo<PlaceTab[]>(() => {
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
    const c: Record<Status, number> = { low: 0, ok: 0, high: 0, unknown: 0 };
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
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const narrowing = filter !== "all" || query.trim() !== "";
  const visible = shown.slice(0, LIMIT);
  const rest = shown.length - visible.length;
  const asOf = new Date(report.fileModifiedAt ?? report.uploadedAt);
  const unitOf = (i: number) => (roles.unit >= 0 ? str(report.rows[i][roles.unit]) : "");
  const statusLabel = (s: Status) => t(`hisobot.status.${s}`);
  const placeLabel = place ? (place.kind === "workshops" ? t("hisobot.col.workshops") : place.short) : "";
  const emptyText = total === 0 ? t("hisobot.place.empty") : t("hisobot.notFound");
  const cols = place ? 8 : 9;

  // «Итого» по складам внизу — только если 1С смогла его посчитать: сумма
  // килограммов со штуками — это «ошибка конвертации», а не число.
  const footTotal = roles.whTotal >= 0 ? report.total?.[roles.whTotal] ?? null : null;
  const showFoot = !!report.total && !narrowing && !place && typeof footTotal === "number";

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
    window.history.replaceState(window.history.state, "", url);
  };
  const tabs: { key: Section; label: string; n: number }[] = [
    ...(all ? [{ key: "hammasi" as const, label: t("all.title"), n: all.items.length }] : []),
    { key: "nazorat", label: t("hisobot.section.stock"), n: report.rows.length },
    ...(idle.length
      ? [{ key: "yotgan" as const, label: t("idle.title"), n: idle.reduce((n, d) => n + d.items.length, 0) }]
      : []),
  ];
  const upload = canUpload && <MaterialUpload />;
  const sections = tabs.length > 1 && (
    <div className="stock-sections" role="group" aria-label={t("hisobot.title")}>
      {tabs.map((s) => (
        <button key={s.key} type="button" aria-pressed={section === s.key} onClick={() => pickSection(s.key)}>
          {s.label}
          <span>{s.n.toLocaleString("ru-RU")}</span>
        </button>
      ))}
    </div>
  );

  // У этих разделов своя дата: свежесть ежедневной проверки к ним не относится.
  if (all && section === "hammasi") {
    return (
      <Page>
        <Header title={t("hisobot.title")} subtitle={t("all.asOf", { date: dmy(all.asOf) })} action={upload} />
        {sections}
        <AllStock data={all} />
      </Page>
    );
  }
  if (idle.length && section === "yotgan") {
    return (
      <Page>
        <Header
          title={t("hisobot.title")}
          subtitle={t("idle.asOf", { date: dmy(idle[0].asOf) })}
          action={upload}
        />
        {sections}
        <IdleStock stores={idle} />
      </Page>
    );
  }

  /** Общий остаток: число или прочерк, если 1С его не посчитала. */
  const restText = (i: number) => {
    const v = report.rows[i][roles.rest];
    return typeof v === "string" ? "—" : show(v ?? 0, report.dec[i][roles.rest] ?? 0);
  };

  return (
    <Page>
      <Header
        title={t("hisobot.title")}
        subtitle={[t("hisobot.kicker"), ...report.title].join(" · ")}
        fresh={isToday}
        freshText={
          isToday ? t("hisobot.freshToday", { time: timeFmt.format(asOf) }) : t("hisobot.staleTitle")
        }
        freshSub={isToday ? undefined : t("hisobot.lastAt", { date: dateTimeFmt.format(asOf) })}
      />

      {sections}
      {/* Полного отчёта ещё нет — вкладок тоже, а загрузить его откуда-то надо */}
      {!all && upload && <Box mb="md">{upload}</Box>}

      {report.isStock && places.length > 0 && (
        <PlaceTabs
          places={places}
          value={placeKey}
          total={report.rows.length}
          onChange={pickPlace}
          t={t}
        />
      )}

      {report.isStock && (
        <Card p={{ base: "sm", sm: "md" }} mb="md">
          {/* компьютер — строка с разделителями, телефон — плитки 2×2
              (.stat-strip в globals.css) */}
          <div className="stat-strip">
            <Counter
              value={total}
              label={place ? t("hisobot.kpi.inPlace") : t("hisobot.kpi.total")}
              color={C.text}
              active={filter === "all"}
              onClick={() => pickFilter("all")}
            />
            {STATUSES.map((s) => (
              <Counter
                key={s}
                value={counts[s]}
                label={t(`hisobot.kpi.${s}`)}
                color={STATUS_COLOR[s]}
                active={filter === s}
                onClick={() => pickFilter(s)}
              />
            ))}

            {/* Полоса распределения — занимает остаток строки */}
            {total > 0 && (
              <Box
                className="stat-strip__bar"
                style={{
                  display: "flex",
                  height: 7,
                  borderRadius: 999,
                  overflow: "hidden",
                  gap: 2,
                  background: C.lineSoft,
                }}
              >
                {BAR.map((s) =>
                  counts[s] ? (
                    <Tooltip
                      key={s}
                      withArrow
                      label={`${t(`hisobot.kpi.${s}`)}: ${counts[s]} · ${t("hisobot.share", { p: pct(counts[s]) })}`}
                    >
                      <div
                        className="grow-x"
                        style={{ background: STATUS_COLOR[s], height: "100%", width: `${(counts[s] / total) * 100}%` }}
                      />
                    </Tooltip>
                  ) : null
                )}
              </Box>
            )}
          </div>
          {/* Мин. и макс. в 1С — на всё предприятие, а не на склад: статус
              позиции на складе — по её общему остатку. Говорим это прямо,
              чтобы «мало» на 40/1 не читали как «мало на 40/1». */}
          {place && (
            <Text size="xs" c="dimmed" mt="sm" px={{ base: 2, sm: "md" }}>
              {place.kind === "workshops" ? t("hisobot.col.workshops") : place.name} · {t("hisobot.place.note")}
            </Text>
          )}
        </Card>
      )}

      {report.isStock && (counts.unknown > 0 || filter === "unknown") && (
        <Group
          gap="sm"
          wrap="nowrap"
          mb="md"
          px="md"
          py={8}
          style={{ border: `1px solid ${C.warnLine}`, background: C.warnBg, borderRadius: 8 }}
        >
          <IconAlertTriangle size={17} color={C.stale} style={{ flex: "none" }} />
          <Text size="sm" c={C.warnText} style={{ flex: 1, minWidth: 0 }}>
            {t("hisobot.unknownBanner", { n: counts.unknown })}
          </Text>
          <Button
            variant="subtle"
            color="orange"
            c={C.warnText}
            fw={600}
            size="compact-sm"
            style={{ flex: "none" }}
            onClick={() => pickFilter("unknown")}
          >
            {filter === "unknown" ? t("hisobot.unknownHide") : t("hisobot.unknownShow")}
          </Button>
        </Group>
      )}

      <Group justify="space-between" mb="sm" gap="sm" wrap="wrap">
        <TextInput
          placeholder={t("hisobot.search")}
          leftSection={<IconSearch size={16} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          style={{ flex: "1 1 280px", maxWidth: 460 }}
        />
        <Group gap="md" wrap="wrap">
          <Text size="sm" c="dimmed" style={NUM}>
            {narrowing
              ? t("hisobot.rowsFiltered", { shown: shown.length, n: total })
              : t("hisobot.rows", { n: total })}
          </Text>
          {report.isStock && (
            <SegmentedControl
              value={view}
              onChange={(v) => setView(v as View)}
              data={[
                { value: "compact", label: t("hisobot.view.compact") },
                { value: "full", label: t("hisobot.view.full") },
              ]}
            />
          )}
          {report.isStock && telegram && telegram.sendTo !== null && (
            <TelegramSend recipients={telegram.sendTo} />
          )}
          {report.isStock && telegram && <TelegramLink linked={telegram.linked} />}
        </Group>
      </Group>

      {report.isStock && view === "compact" ? (
        <>
          {/* Компьютер: таблица с раскрытием по складам */}
          <Box visibleFrom="sm">
            <Frame>
              <Table
                stickyHeader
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
                        <Th right>{t("hisobot.col.workshops")}</Th>
                        <Th right>{t("hisobot.col.warehouses")}</Th>
                      </>
                    )}
                    <Th>{t("hisobot.col.status")}</Th>
                    <Th w={40} />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {visible.map((i) => {
                    const row = report.rows[i];
                    const dec = report.dec[i];
                    const s = statuses[i];
                    const isOpen = open.has(i);
                    const minCell = (
                      <Table.Td ta="right" c={C.body} style={NUM}>{show(row[roles.min], dec[roles.min])}</Table.Td>
                    );
                    const maxCell = (
                      <Table.Td ta="right" c={C.body} style={NUM}>{show(row[roles.max], dec[roles.max])}</Table.Td>
                    );
                    const restCell = (
                      <Table.Td ta="right">
                        <Text size="sm" fw={place ? 500 : 600} c={place ? C.body : undefined} style={NUM}>
                          {restText(i)}
                        </Text>
                        {s !== "unknown" && (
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
                            <Text size="sm" fw={500} lh={1.35}>{show(row[roles.name])}</Text>
                            <Text size="xs" c="dimmed" mt={2}>
                              {[show(row[roles.code]), unitOf(i)].filter(Boolean).join(" · ")}
                            </Text>
                          </Table.Td>
                          {place ? (
                            <>
                              <Table.Td ta="right">
                                <Text size="sm" fw={700} style={NUM}>{show(row[place.col], dec[place.col])}</Text>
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
                              <Table.Td ta="right" c={C.body} style={NUM}>
                                {roles.workshops >= 0 ? showNum(row[roles.workshops], dec[roles.workshops]) : ""}
                              </Table.Td>
                              <Table.Td ta="right" c={C.body} style={NUM}>
                                {roles.whTotal >= 0 ? showNum(row[roles.whTotal], dec[roles.whTotal]) : ""}
                              </Table.Td>
                            </>
                          )}
                          <Table.Td><StatusMark status={s} label={statusLabel(s)} hint={t("hisobot.unknownHint")} /></Table.Td>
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
                {showFoot && (
                  <Table.Tfoot>
                    <Table.Tr style={{ background: C.soft }}>
                      <Table.Td />
                      <Table.Td fw={700}>{show(report.total?.find((v) => v !== null) ?? null)}</Table.Td>
                      <Table.Td colSpan={4} />
                      <Table.Td ta="right" fw={700} style={NUM}>
                        {show(footTotal, report.totalDec?.[roles.whTotal] ?? null)}
                      </Table.Td>
                      <Table.Td colSpan={2} />
                    </Table.Tr>
                  </Table.Tfoot>
                )}
              </Table>
            </Frame>
          </Box>

          {/* Телефон: карточки вместо таблицы */}
          <Stack hiddenFrom="sm" gap="xs">
            {visible.map((i) => {
              const row = report.rows[i];
              const dec = report.dec[i];
              const s = statuses[i];
              const isOpen = open.has(i);
              return (
                <Card
                  key={i}
                  p="sm"
                  shadow="none"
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
                  style={{ cursor: "pointer" }}
                >
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Box style={{ minWidth: 0 }}>
                      <Text size="sm" fw={600} lh={1.35}>{show(row[roles.name])}</Text>
                      <Text size="xs" c="dimmed" mt={2}>
                        {["№ " + show(row[roles.num], 0), show(row[roles.code])].filter(Boolean).join(" · ")}
                      </Text>
                    </Box>
                    <StatusMark status={s} label={statusLabel(s)} hint={t("hisobot.unknownHint")} />
                  </Group>
                  <Group justify="space-between" align="flex-end" mt="sm" wrap="nowrap">
                    <Box style={{ minWidth: 0 }}>
                      <Text size="xs" c="dimmed" truncate>{place ? placeLabel : t("hisobot.col.rest")}</Text>
                      <Text fw={700} style={{ ...NUM, fontSize: 18 }}>
                        {place ? show(row[place.col], dec[place.col]) : restText(i)}{" "}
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
                        {t("hisobot.col.min")}: <b>{show(row[roles.min], dec[roles.min])}</b>
                      </Text>
                      <Text size="xs" c={C.body} style={NUM}>
                        {t("hisobot.col.max")}: <b>{show(row[roles.max], dec[roles.max])}</b>
                      </Text>
                    </Box>
                  </Group>
                  {s !== "unknown" && (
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
          </Stack>
        </>
      ) : (
        <FullTable
          report={report}
          rows={visible}
          narrowing={narrowing || !!place}
          mark={place?.col ?? -1}
          emptyText={emptyText}
        />
      )}

      {rest > 0 && (
        <Text size="sm" c="dimmed" mt="sm" ta="center">
          {t("hisobot.more", { shown: visible.length, rest })}
        </Text>
      )}

      <Text size="xs" c="dimmed" mt="md" ta="right">
        {t("hisobot.source", { file: report.fileName, date: dateTimeFmt.format(new Date(report.uploadedAt)) })}
      </Text>
    </Page>
  );
}

// ─── Детали ───

/** Шапка как у остальных страниц; справа — свежесть данных. */
function Header({ title, subtitle, fresh, freshText, freshSub, action }: {
  title: string; subtitle: string; fresh?: boolean; freshText?: string; freshSub?: string;
  action?: React.ReactNode;
}) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" gap="sm">
      <Stack gap={2} style={{ flex: "1 1 260px", minWidth: 0 }}>
        <Title order={2}>{title}</Title>
        <Text c="dimmed" size="sm">{subtitle}</Text>
      </Stack>
      {freshText && (
        <Group gap={8} wrap="nowrap" align="flex-start">
          <Box
            mt={6}
            style={{ width: 8, height: 8, borderRadius: 4, flex: "none", background: fresh ? C.ok : C.high }}
          />
          <Box>
            <Text size="sm" fw={600} c={fresh ? C.text : C.stale}>{freshText}</Text>
            {freshSub && <Text size="xs" c="dimmed">{freshSub}</Text>}
          </Box>
        </Group>
      )}
      {action}
    </Group>
  );
}

/** Счётчик в полосе сводки: число и подпись; нажатие — фильтр таблицы. */
function Counter({ value, label, color, active, onClick }: {
  value: number; label: string; color: string; active: boolean; onClick: () => void;
}) {
  // Разделители между счётчиками и плитки на телефоне — в .stat-strip
  // (globals.css): там же кнопка растягивается на всю плитку.
  return (
    <Box
      className="stat-strip__item stat-strip__item--button"
      style={{ padding: "2px 0" }}
    >
      <UnstyledButton
        onClick={onClick}
        aria-pressed={active}
        px="md"
        py={6}
        mx={6}
        style={{
          display: "flex",
          alignItems: "baseline",
          gap: 8,
          borderRadius: 6,
          background: active ? "var(--mantine-color-gray-1)" : undefined,
          transition: "background .15s ease",
        }}
      >
        <Text fw={800} size="26px" c={color} lh={1} style={NUM}>{value}</Text>
        <Text size="sm" c="dimmed">{label}</Text>
      </UnstyledButton>
    </Box>
  );
}

/** Статус позиции; у «неизвестно» — подсказка, почему. */
function StatusMark({ status, label, hint }: { status: Status; label: string; hint: string }) {
  const mark = (
    <Group gap={6} wrap="nowrap" style={{ flex: "none" }}>
      <Box style={{ width: 7, height: 7, borderRadius: 4, background: STATUS_COLOR[status], flex: "none" }} />
      <Text size="sm" fw={500} c={STATUS_COLOR[status]} style={{ whiteSpace: "nowrap" }}>{label}</Text>
    </Group>
  );
  if (status !== "unknown") return mark;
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

/** Рамка таблицы с собственной прокруткой — внутри неё шапка остаётся на месте. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <Card p={0} style={{ overflow: "auto", maxHeight: "calc(100vh - 220px)" }}>
      {children}
    </Card>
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
  } else if (status === "low" && min !== null) {
    const d = maxDec(dec[roles.min], dec[roles.rest] ?? 0);
    gap = { text: t("hisobot.shortage", { v: show(round(min - rest), d), unit }), color: C.low };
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
  const colCount = report.columns.length;
  const tint = (c: number) => (c === mark ? "var(--mantine-color-gray-1)" : undefined);
  return (
    <Frame>
      <Table
        stickyHeader
        highlightOnHover
        withColumnBorders
        verticalSpacing={8}
        horizontalSpacing="sm"
        borderColor={C.lineSoft}
        fz="sm"
        style={{ minWidth: Math.max(720, colCount * 120) }}
      >
        <Table.Thead>
          <Table.Tr>
            {report.columns.map((col, c) => (
              <Table.Th
                key={c}
                ta={report.numeric[c] ? "right" : "left"}
                style={{
                  background: c === mark ? "var(--mantine-color-gray-2)" : C.soft,
                  color: c === mark ? C.text : C.body,
                  fontSize: 12,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  verticalAlign: "bottom",
                  borderBottom: `1px solid ${c === mark ? C.text : C.line}`,
                  minWidth: c === report.roles.name ? 280 : undefined,
                }}
              >
                {col}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {rows.map((i) => {
            const row = report.rows[i];
            return (
              <Table.Tr key={i}>
                {row.map((v, c) => (
                  <Table.Td
                    key={c}
                    ta={report.numeric[c] ? "right" : "left"}
                    c={isErr(v) ? C.dim : c === report.roles.name || c === report.roles.rest || c === mark ? C.text : C.body}
                    fw={c === report.roles.name || c === report.roles.rest || c === mark ? 500 : undefined}
                    bg={tint(c)}
                    style={report.numeric[c] ? NUM : undefined}
                  >
                    {show(v, report.dec[i][c])}
                  </Table.Td>
                ))}
              </Table.Tr>
            );
          })}
          {rows.length === 0 && <Empty colSpan={colCount} text={emptyText} />}
        </Table.Tbody>
        {report.total && !narrowing && (
          <Table.Tfoot>
            <Table.Tr style={{ background: C.soft }}>
              {report.total.map((v, c) => (
                <Table.Td
                  key={c}
                  ta={report.numeric[c] ? "right" : "left"}
                  fw={700}
                  c={isErr(v) ? C.dim : undefined}
                  style={report.numeric[c] ? NUM : undefined}
                >
                  {show(v, report.totalDec?.[c] ?? null)}
                </Table.Td>
              ))}
            </Table.Tr>
          </Table.Tfoot>
        )}
      </Table>
    </Frame>
  );
}
