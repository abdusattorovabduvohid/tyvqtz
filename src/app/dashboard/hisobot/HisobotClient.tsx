"use client";

import { Fragment, useMemo, useState } from "react";
import {
  Box,
  Group,
  Progress,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronDown,
  IconFileSpreadsheet,
  IconSearch,
} from "@tabler/icons-react";
import { Page } from "@/components/Page";
import { useI18n } from "@/components/I18nProvider";
import type { Cell, Dec, Report } from "@/lib/hisobot";

// Тысячи строк на слабом телефоне рисуются секундами. Показываем первые
// LIMIT, остальное — через поиск.
const LIMIT = 300;

const C = {
  navy: "#0f1e3d",
  sub: "#5b6b8c",
  muted: "#8a93a8",
  line: "#e6eaf2",
  lineSoft: "#eef1f6",
  soft: "#f7f9fc",
  low: "#e03131",
  ok: "#2f9e44",
  high: "#f08c00",
};

type Status = "low" | "ok" | "high";
type Filter = "all" | Status;
type View = "compact" | "full";

const STATUS_COLOR: Record<Status, string> = { low: C.low, ok: C.ok, high: C.high };
const STATUS_TINT: Record<Status, string> = { low: "#fff5f5", ok: "#ebfbee", high: "#fff9db" };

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

const num = (v: Cell) => (typeof v === "number" ? v : null);
const maxDec = (a: Dec, b: Dec): Dec => (a === null || b === null ? null : Math.max(a, b));
const round = (n: number) => Math.round(n * 1e9) / 1e9;

// ─── Состояние запаса ───

// Пустой остаток в 1С означает ноль — такая позиция тоже ниже минимума.
function statusOf(row: Cell[], r: Report["roles"]): Status {
  const rest = num(row[r.rest]) ?? 0;
  const min = num(row[r.min]);
  const max = num(row[r.max]);
  if (min !== null && min > 0 && rest < min) return "low";
  if (max !== null && max > 0 && rest > max) return "high";
  return "ok";
}

// ─── Мелкие детали ───

function StatusPill({ status, label }: { status: Status; label: string }) {
  return (
    <Box
      component="span"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 999,
        background: STATUS_TINT[status],
        color: STATUS_COLOR[status],
        fontSize: 12,
        fontWeight: 700,
        whiteSpace: "nowrap",
      }}
    >
      <Box component="span" style={{ width: 6, height: 6, borderRadius: 3, background: STATUS_COLOR[status] }} />
      {label}
    </Box>
  );
}

/** Полоса заполнения: остаток относительно максимума, риска — минимум. */
function Gauge({ rest, min, max, status, width = "100%" }: {
  rest: number; min: number | null; max: number | null; status: Status; width?: number | string;
}) {
  const scale = Math.max(max ?? 0, min ?? 0, rest) || 1;
  const fill = Math.min(100, (rest / scale) * 100);
  const minAt = min && min > 0 ? Math.min(100, (min / scale) * 100) : null;
  return (
    <Box style={{ position: "relative", height: 6, width, borderRadius: 3, background: C.lineSoft }}>
      <Box
        style={{
          position: "absolute", left: 0, top: 0, bottom: 0, width: `${fill}%`,
          borderRadius: 3, background: STATUS_COLOR[status],
        }}
      />
      {minAt !== null && (
        <Box
          style={{
            position: "absolute", left: `calc(${minAt}% - 1px)`, top: -3, bottom: -3,
            width: 2, borderRadius: 1, background: C.navy, opacity: 0.45,
          }}
        />
      )}
    </Box>
  );
}

function Kpi({ label, value, hint, color, active, onClick }: {
  label: string; value: number; hint: string; color: string; active: boolean; onClick: () => void;
}) {
  return (
    <UnstyledButton
      onClick={onClick}
      style={{
        background: "#fff",
        border: `1px solid ${active ? color : C.line}`,
        borderRadius: 16,
        padding: "16px 18px",
        boxShadow: active
          ? `0 0 0 3px ${color}22`
          : "0 1px 2px rgba(16,32,64,.04), 0 8px 24px rgba(16,32,64,.05)",
        transition: "box-shadow .15s ease, border-color .15s ease",
      }}
    >
      <Group gap={8} wrap="nowrap">
        <Box style={{ width: 8, height: 8, borderRadius: 4, background: color, flex: "none" }} />
        <Text size="11px" fw={700} c={C.muted} tt="uppercase" lh={1.2} style={{ letterSpacing: 0.6 }}>
          {label}
        </Text>
      </Group>
      <Text
        mt={10}
        fw={800}
        lh={1}
        c={C.navy}
        style={{ ...NUM, fontSize: "clamp(26px, 5vw, 34px)", letterSpacing: -1 }}
      >
        {value}
      </Text>
      <Text mt={8} size="xs" c={C.sub}>
        {hint}
      </Text>
    </UnstyledButton>
  );
}

// ─── Страница ───

export function HisobotClient({ report, isToday }: { report: Report | null; isToday: boolean }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>(report?.isStock ? "compact" : "full");
  const [open, setOpen] = useState<Set<number>>(() => new Set());

  const statuses = useMemo<Status[]>(
    () => (report?.isStock ? report.rows.map((row) => statusOf(row, report.roles)) : []),
    [report]
  );
  const counts = useMemo(() => {
    const c = { low: 0, ok: 0, high: 0 };
    statuses.forEach((s) => c[s]++);
    return c;
  }, [statuses]);

  // Индексы строк после фильтра и поиска — по ним же раскрытие и номера.
  const shown = useMemo(() => {
    if (!report) return [];
    const q = query.trim().replace(/\s+/g, " ").toLowerCase();
    const out: number[] = [];
    report.rows.forEach((row, i) => {
      if (filter !== "all" && statuses[i] !== filter) return;
      if (q && !row.some((v) => v !== null && String(v).toLowerCase().includes(q))) return;
      out.push(i);
    });
    return out;
  }, [report, statuses, query, filter]);

  if (!report) {
    return (
      <Page>
        <Hero title={t("hisobot.title")} kicker={t("hisobot.kicker")} />
        <Box
          style={{
            background: "#fff", border: `1px solid ${C.line}`, borderRadius: 20,
            padding: "48px 24px", textAlign: "center",
          }}
        >
          <IconFileSpreadsheet size={44} color={C.muted} stroke={1.5} />
          <Text fw={700} c={C.navy} mt="sm">{t("hisobot.empty")}</Text>
          <Text c={C.sub} size="sm" mt={4}>{t("hisobot.emptyHint")}</Text>
        </Box>
      </Page>
    );
  }

  const { roles } = report;
  const total = report.rows.length;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const narrowing = filter !== "all" || query.trim() !== "";
  const visible = shown.slice(0, LIMIT);
  const rest = shown.length - visible.length;
  const asOf = new Date(report.fileModifiedAt ?? report.uploadedAt);
  const unitOf = (i: number) => (roles.unit >= 0 ? str(report.rows[i][roles.unit]) : "");
  const statusLabel = (s: Status) => t(`hisobot.status.${s}`);

  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const pickFilter = (f: Filter) => setFilter((cur) => (cur === f && f !== "all" ? "all" : f));

  return (
    <Page>
      <Hero
        title={t("hisobot.title")}
        kicker={t("hisobot.kicker")}
        meta={report.title}
        fresh={isToday}
        freshText={
          isToday
            ? t("hisobot.freshToday", { time: timeFmt.format(asOf) })
            : t("hisobot.staleTitle")
        }
        freshSub={
          isToday
            ? report.fileName
            : t("hisobot.lastAt", { date: dateTimeFmt.format(asOf) })
        }
      />

      {report.isStock && (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
            <Kpi
              label={t("hisobot.kpi.total")}
              value={total}
              hint={t("hisobot.kpi.totalHint")}
              color={C.navy}
              active={filter === "all"}
              onClick={() => pickFilter("all")}
            />
            <Kpi
              label={t("hisobot.kpi.low")}
              value={counts.low}
              hint={t("hisobot.share", { p: pct(counts.low) })}
              color={C.low}
              active={filter === "low"}
              onClick={() => pickFilter("low")}
            />
            <Kpi
              label={t("hisobot.kpi.ok")}
              value={counts.ok}
              hint={t("hisobot.share", { p: pct(counts.ok) })}
              color={C.ok}
              active={filter === "ok"}
              onClick={() => pickFilter("ok")}
            />
            <Kpi
              label={t("hisobot.kpi.high")}
              value={counts.high}
              hint={t("hisobot.share", { p: pct(counts.high) })}
              color={C.high}
              active={filter === "high"}
              onClick={() => pickFilter("high")}
            />
          </SimpleGrid>
          <Progress.Root size={8} radius="xl" mt="md" mb="lg" bg={C.lineSoft}>
            <Progress.Section value={(counts.low / total) * 100} color={C.low} />
            <Progress.Section value={(counts.ok / total) * 100} color={C.ok} />
            <Progress.Section value={(counts.high / total) * 100} color={C.high} />
          </Progress.Root>
        </>
      )}

      <Group justify="space-between" mb="sm" gap="sm" wrap="wrap">
        <TextInput
          placeholder={t("hisobot.search")}
          leftSection={<IconSearch size={16} color={C.muted} />}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          radius="md"
          style={{ flex: "1 1 280px", maxWidth: 460 }}
        />
        <Group gap="md" wrap="wrap">
          <Text size="sm" c={C.sub} style={NUM}>
            {narrowing
              ? t("hisobot.rowsFiltered", { shown: shown.length, n: total })
              : t("hisobot.rows", { n: total })}
          </Text>
          {report.isStock && (
            <SegmentedControl
              radius="md"
              value={view}
              onChange={(v) => setView(v as View)}
              data={[
                { value: "compact", label: t("hisobot.view.compact") },
                { value: "full", label: t("hisobot.view.full") },
              ]}
            />
          )}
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
                verticalSpacing={12}
                horizontalSpacing="md"
                borderColor={C.lineSoft}
                fz="sm"
              >
                <Table.Thead>
                  <Table.Tr>
                    <Th w={56}>№</Th>
                    <Th>{t("hisobot.col.item")}</Th>
                    <Th right>{t("hisobot.col.min")}</Th>
                    <Th right>{t("hisobot.col.max")}</Th>
                    <Th right w={190}>{t("hisobot.col.rest")}</Th>
                    <Th right>{t("hisobot.col.workshops")}</Th>
                    <Th right>{t("hisobot.col.warehouses")}</Th>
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
                    return (
                      <Fragment key={i}>
                        <Table.Tr onClick={() => toggle(i)} style={{ cursor: "pointer" }}>
                          <Table.Td
                            c={C.muted}
                            style={{ ...NUM, boxShadow: s !== "ok" ? `inset 3px 0 0 ${STATUS_COLOR[s]}` : undefined }}
                          >
                            {show(row[roles.num], 0)}
                          </Table.Td>
                          <Table.Td style={{ minWidth: 260 }}>
                            <Text size="sm" fw={600} c={C.navy} lh={1.35}>
                              {show(row[roles.name])}
                            </Text>
                            <Text size="xs" c={C.muted} mt={2}>
                              {[show(row[roles.code]), unitOf(i)].filter(Boolean).join(" · ")}
                            </Text>
                          </Table.Td>
                          <Table.Td ta="right" c={C.sub} style={NUM}>{show(row[roles.min], dec[roles.min])}</Table.Td>
                          <Table.Td ta="right" c={C.sub} style={NUM}>{show(row[roles.max], dec[roles.max])}</Table.Td>
                          <Table.Td ta="right">
                            <Text size="sm" fw={700} c={C.navy} style={NUM}>
                              {show(row[roles.rest] ?? 0, dec[roles.rest] ?? 0)}
                            </Text>
                            <Box mt={6} ml="auto" w={150}>
                              <Gauge
                                rest={num(row[roles.rest]) ?? 0}
                                min={num(row[roles.min])}
                                max={num(row[roles.max])}
                                status={s}
                              />
                            </Box>
                          </Table.Td>
                          <Table.Td ta="right" c={C.sub} style={NUM}>
                            {roles.workshops >= 0 ? show(row[roles.workshops], dec[roles.workshops]) : ""}
                          </Table.Td>
                          <Table.Td ta="right" c={C.sub} style={NUM}>
                            {roles.whTotal >= 0 ? show(row[roles.whTotal], dec[roles.whTotal]) : ""}
                          </Table.Td>
                          <Table.Td><StatusPill status={s} label={statusLabel(s)} /></Table.Td>
                          <Table.Td>
                            <IconChevronDown
                              size={16}
                              color={C.muted}
                              style={{ transition: "transform .15s", transform: isOpen ? "rotate(180deg)" : undefined }}
                            />
                          </Table.Td>
                        </Table.Tr>
                        {isOpen && (
                          <Table.Tr style={{ background: "#fbfcfe" }}>
                            <Table.Td colSpan={9} style={{ padding: "6px 20px 18px 72px" }}>
                              <Breakdown report={report} i={i} status={s} t={t} />
                            </Table.Td>
                          </Table.Tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {visible.length === 0 && <Empty colSpan={9} text={t("hisobot.notFound")} />}
                </Table.Tbody>
                {report.total && !narrowing && (
                  <Table.Tfoot>
                    <Table.Tr style={{ background: C.soft }}>
                      <Table.Td />
                      <Table.Td fw={700} c={C.navy}>{show(report.total.find((v) => v !== null) ?? null)}</Table.Td>
                      <Table.Td colSpan={4} />
                      <Table.Td ta="right" fw={700} c={C.navy} style={NUM}>
                        {roles.whTotal >= 0 ? show(report.total[roles.whTotal], report.totalDec?.[roles.whTotal] ?? null) : ""}
                      </Table.Td>
                      <Table.Td colSpan={2} />
                    </Table.Tr>
                  </Table.Tfoot>
                )}
              </Table>
            </Frame>
          </Box>

          {/* Телефон: карточки вместо таблицы */}
          <Stack hiddenFrom="sm" gap="sm">
            {visible.map((i) => {
              const row = report.rows[i];
              const dec = report.dec[i];
              const s = statuses[i];
              const isOpen = open.has(i);
              return (
                <Box
                  key={i}
                  onClick={() => toggle(i)}
                  style={{
                    background: "#fff",
                    border: `1px solid ${C.line}`,
                    borderLeft: `3px solid ${STATUS_COLOR[s]}`,
                    borderRadius: 14,
                    padding: "14px 14px 12px",
                    cursor: "pointer",
                  }}
                >
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="sm">
                    <Box style={{ minWidth: 0 }}>
                      <Text size="sm" fw={700} c={C.navy} lh={1.35}>{show(row[roles.name])}</Text>
                      <Text size="xs" c={C.muted} mt={2}>
                        {["№ " + show(row[roles.num], 0), show(row[roles.code])].filter(Boolean).join(" · ")}
                      </Text>
                    </Box>
                    <StatusPill status={s} label={statusLabel(s)} />
                  </Group>
                  <Group justify="space-between" align="flex-end" mt="sm" wrap="nowrap">
                    <Box>
                      <Text size="11px" fw={700} c={C.muted} tt="uppercase" style={{ letterSpacing: 0.6 }}>
                        {t("hisobot.col.rest")}
                      </Text>
                      <Text fw={800} c={C.navy} style={{ ...NUM, fontSize: 20, letterSpacing: -0.4 }}>
                        {show(row[roles.rest] ?? 0, dec[roles.rest] ?? 0)}{" "}
                        <Text component="span" size="sm" fw={600} c={C.muted}>{unitOf(i)}</Text>
                      </Text>
                    </Box>
                    <Box ta="right">
                      <Text size="xs" c={C.sub} style={NUM}>
                        {t("hisobot.col.min")}: <b>{show(row[roles.min], dec[roles.min])}</b>
                      </Text>
                      <Text size="xs" c={C.sub} style={NUM}>
                        {t("hisobot.col.max")}: <b>{show(row[roles.max], dec[roles.max])}</b>
                      </Text>
                    </Box>
                  </Group>
                  <Box mt={10}>
                    <Gauge
                      rest={num(row[roles.rest]) ?? 0}
                      min={num(row[roles.min])}
                      max={num(row[roles.max])}
                      status={s}
                    />
                  </Box>
                  {isOpen && (
                    <Box mt="md" pt="sm" style={{ borderTop: `1px dashed ${C.line}` }}>
                      <Breakdown report={report} i={i} status={s} t={t} />
                    </Box>
                  )}
                </Box>
              );
            })}
            {visible.length === 0 && (
              <Text c={C.muted} ta="center" py="lg">{t("hisobot.notFound")}</Text>
            )}
          </Stack>
        </>
      ) : (
        <FullTable report={report} rows={visible} statuses={statuses} narrowing={narrowing} t={t} />
      )}

      {rest > 0 && (
        <Text size="sm" c={C.sub} mt="sm" ta="center">
          {t("hisobot.more", { shown: visible.length, rest })}
        </Text>
      )}

      <Text size="xs" c={C.muted} mt="md" ta="right">
        {t("hisobot.source", { file: report.fileName, date: dateTimeFmt.format(new Date(report.uploadedAt)) })}
      </Text>
    </Page>
  );
}

const str = (v: Cell) => (v === null ? "" : String(v));

type T = (key: string, params?: Record<string, string | number>) => string;

function Hero({ title, kicker, meta = [], fresh, freshText, freshSub }: {
  title: string; kicker: string; meta?: string[]; fresh?: boolean; freshText?: string; freshSub?: string;
}) {
  return (
    <Box
      mb="lg"
      style={{
        position: "relative",
        overflow: "hidden",
        borderRadius: 20,
        padding: "24px 26px",
        color: "#fff",
        background: "linear-gradient(135deg, #0f1e3d 0%, #1a3160 55%, #24467f 100%)",
        boxShadow: "0 12px 32px rgba(15,30,61,.18)",
      }}
    >
      {/* мягкое свечение в углу — чтобы плашка не выглядела плоской заливкой */}
      <Box
        style={{
          position: "absolute", right: -80, top: -120, width: 320, height: 320, borderRadius: "50%",
          background: "radial-gradient(circle, rgba(255,255,255,.12) 0%, rgba(255,255,255,0) 70%)",
          pointerEvents: "none",
        }}
      />
      <Group justify="space-between" align="flex-start" gap="lg" wrap="wrap" style={{ position: "relative" }}>
        <Box style={{ minWidth: 0 }}>
          <Text size="11px" fw={700} tt="uppercase" c="rgba(255,255,255,.6)" style={{ letterSpacing: 1.4 }}>
            {kicker}
          </Text>
          <Title order={2} c="#fff" mt={6} style={{ letterSpacing: -0.5 }}>
            {title}
          </Title>
          {meta.length > 0 && (
            <Group gap="xl" mt="md" wrap="wrap">
              {meta.map((line) => {
                const at = line.indexOf(":");
                const label = at > 0 ? line.slice(0, at) : "";
                const value = at > 0 ? line.slice(at + 1).trim() : line;
                return (
                  <Box key={line}>
                    {label && (
                      <Text size="11px" c="rgba(255,255,255,.55)" tt="uppercase" fw={600} style={{ letterSpacing: 0.8 }}>
                        {label}
                      </Text>
                    )}
                    <Text size="sm" fw={600} c="#fff" mt={2}>{value}</Text>
                  </Box>
                );
              })}
            </Group>
          )}
        </Box>
        {freshText && (
          <Box
            style={{
              background: "rgba(255,255,255,.08)",
              border: "1px solid rgba(255,255,255,.14)",
              borderRadius: 14,
              padding: "10px 14px",
              maxWidth: 320,
            }}
          >
            <Group gap={8} wrap="nowrap">
              <Box
                style={{
                  width: 8, height: 8, borderRadius: 4, flex: "none",
                  background: fresh ? "#51cf66" : "#ffd43b",
                  boxShadow: `0 0 0 4px ${fresh ? "rgba(81,207,102,.2)" : "rgba(255,212,59,.2)"}`,
                }}
              />
              <Text size="sm" fw={700} c="#fff">{freshText}</Text>
            </Group>
            {freshSub && (
              <Text size="xs" c="rgba(255,255,255,.6)" mt={4} style={{ wordBreak: "break-word" }}>
                {freshSub}
              </Text>
            )}
          </Box>
        )}
      </Group>
    </Box>
  );
}

/** Рамка таблицы с собственной прокруткой — внутри неё шапка остаётся на месте. */
function Frame({ children }: { children: React.ReactNode }) {
  return (
    <Box
      style={{
        background: "#fff",
        border: `1px solid ${C.line}`,
        borderRadius: 16,
        boxShadow: "0 1px 2px rgba(16,32,64,.04), 0 8px 24px rgba(16,32,64,.05)",
        overflow: "auto",
        maxHeight: "calc(100vh - 220px)",
      }}
    >
      {children}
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
        color: C.muted,
        fontSize: 11,
        fontWeight: 700,
        textTransform: "uppercase",
        letterSpacing: 0.6,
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
        <Text c={C.muted} ta="center" py="lg">{text}</Text>
      </Table.Td>
    </Table.Tr>
  );
}

/** Раскрытая позиция: сколько не хватает и где лежит — по цехам и складам. */
function Breakdown({ report, i, status, t }: { report: Report; i: number; status: Status; t: T }) {
  const { roles } = report;
  const row = report.rows[i];
  const dec = report.dec[i];
  const unit = roles.unit >= 0 ? str(row[roles.unit]) : "";
  const rest = num(row[roles.rest]) ?? 0;
  const min = num(row[roles.min]);
  const max = num(row[roles.max]);

  const places: { label: string; value: string }[] = [];
  if (roles.workshops >= 0 && row[roles.workshops] !== null) {
    places.push({ label: t("hisobot.col.workshops"), value: show(row[roles.workshops], dec[roles.workshops]) });
  }
  report.columns.forEach((label, c) => {
    if (!report.group[c] || c === roles.whTotal || row[c] === null) return;
    places.push({ label, value: show(row[c], dec[c]) });
  });

  let gap: { text: string; color: string } | null = null;
  if (status === "low" && min !== null) {
    const d = maxDec(dec[roles.min], dec[roles.rest] ?? 0);
    gap = { text: t("hisobot.shortage", { v: show(round(min - rest), d), unit }), color: C.low };
  } else if (status === "high" && max !== null) {
    const d = maxDec(dec[roles.max], dec[roles.rest]);
    gap = { text: t("hisobot.excess", { v: show(round(rest - max), d), unit }), color: C.high };
  }

  return (
    <Box>
      {gap && (
        <Text size="sm" fw={700} c={gap.color} mb="sm" style={NUM}>
          {gap.text}
        </Text>
      )}
      <Text size="11px" fw={700} c={C.muted} tt="uppercase" mb={8} style={{ letterSpacing: 0.6 }}>
        {t("hisobot.where")}
      </Text>
      {places.length === 0 ? (
        <Text size="sm" c={C.sub}>{t("hisobot.nowhere")}</Text>
      ) : (
        <Group gap={8} wrap="wrap">
          {places.map((p) => (
            <Box
              key={p.label}
              style={{
                background: "#fff",
                border: `1px solid ${C.line}`,
                borderRadius: 12,
                padding: "8px 12px",
              }}
            >
              <Text size="11px" c={C.muted} lh={1.3}>{p.label}</Text>
              <Text size="sm" fw={700} c={C.navy} style={NUM}>
                {p.value}{" "}
                <Text component="span" size="xs" fw={600} c={C.muted}>{unit}</Text>
              </Text>
            </Box>
          ))}
        </Group>
      )}
    </Box>
  );
}

/** Таблица ровно как в 1С: все колонки, все склады, те же подписи и числа. */
function FullTable({ report, rows, statuses, narrowing, t }: {
  report: Report; rows: number[]; statuses: Status[]; narrowing: boolean; t: T;
}) {
  const colCount = report.columns.length;
  return (
    <Frame>
      <Table
        stickyHeader
        highlightOnHover
        verticalSpacing={10}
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
                  background: C.soft,
                  color: C.sub,
                  fontSize: 12,
                  fontWeight: 700,
                  lineHeight: 1.3,
                  verticalAlign: "bottom",
                  borderBottom: `1px solid ${C.line}`,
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
            const s = statuses[i];
            return (
              <Table.Tr key={i}>
                {row.map((v, c) => (
                  <Table.Td
                    key={c}
                    ta={report.numeric[c] ? "right" : "left"}
                    c={c === report.roles.name ? C.navy : C.sub}
                    fw={c === report.roles.name || c === report.roles.rest ? 600 : undefined}
                    style={{
                      ...(report.numeric[c] ? NUM : null),
                      boxShadow:
                        c === 0 && s && s !== "ok" ? `inset 3px 0 0 ${STATUS_COLOR[s]}` : undefined,
                    }}
                  >
                    {show(v, report.dec[i][c])}
                  </Table.Td>
                ))}
              </Table.Tr>
            );
          })}
          {rows.length === 0 && <Empty colSpan={colCount} text={t("hisobot.notFound")} />}
        </Table.Tbody>
        {report.total && !narrowing && (
          <Table.Tfoot>
            <Table.Tr style={{ background: C.soft }}>
              {report.total.map((v, c) => (
                <Table.Td
                  key={c}
                  ta={report.numeric[c] ? "right" : "left"}
                  fw={700}
                  c={C.navy}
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
