// Телеграм-сводка по отчёту склада: что закончилось, что ушло ниже минимума,
// что перевалило за максимум.
//
// Шлём, когда с завода пришёл новый отчёт, и сравниваем его с предыдущим:
//   · первый отчёт за день — сводка (сколько ниже минимума, выше максимума,
//     что закончилось) плюс изменения со вчера;
//   · повторный за день (1С пересохранила файл) — только изменения, а если
//     их нет — молчим, чтобы не слать одно и то же по пять раз.
//
// Получатели — те, кто и так видит страницу склада (роль с «hisobot → view»,
// суперадмин) и подключил телеграм. Остальным складские цифры не уходят.
//
// Тексты на узбекском, как и остальные уведомления (см. notify.ts).

import { prisma } from "./db";
import { notifyTelegram } from "./notify";
import { can, parsePermissions } from "./permissions";
import { tashkentDayStart } from "./security-alert";
import type { Cell, Dec, ParsedReport } from "./hisobot";

/** Состояние позиции. out — частный случай low: остатка нет совсем. */
export type StockState = "out" | "low" | "ok" | "high";

export interface Item {
  key: string;
  name: string;
  unit: string;
  rest: number;
  restDec: Dec;
  min: number | null;
  minDec: Dec;
  max: number | null;
  maxDec: Dec;
  state: StockState;
}

export interface Changes {
  /** Закончились: было что-то, стало 0. */
  out: Item[];
  /** Ушли ниже минимума (из нормы или из «много»). */
  low: Item[];
  /** Перевалили за максимум. */
  high: Item[];
  /** Вернулись в норму из «мало» или «нет». */
  back: Item[];
}

// Столько позиций на раздел, дальше — «и ещё N». Телеграм режет сообщения
// длиннее 4096 символов, а длинный список на телефоне всё равно не читают:
// для этого есть кнопка на страницу.
const LIST_LIMIT = 10;
const TEXT_LIMIT = 3800;

const num = (v: Cell) => (typeof v === "number" ? v : null);
const str = (v: Cell) => (v === null ? "" : String(v));

// Та же логика, что и на странице (HisobotClient → statusOf): пустой
// остаток в 1С — это ноль.
function stateOf(rest: number, min: number | null, max: number | null): StockState {
  if (min !== null && min > 0 && rest < min) return rest <= 0 ? "out" : "low";
  if (max !== null && max > 0 && rest > max) return "high";
  return "ok";
}

export function itemsOf(r: ParsedReport): Item[] {
  if (!r.isStock) return [];
  const R = r.roles;
  return r.rows.map((row, i) => {
    const rest = num(row[R.rest]) ?? 0;
    const min = num(row[R.min]);
    const max = num(row[R.max]);
    const code = R.code >= 0 ? str(row[R.code]) : "";
    const name = str(row[R.name]);
    return {
      // Код у 1С уникален, но на всякий случай добавляем название: две
      // позиции с пустым кодом не должны слипнуться в одну.
      key: `${code}|${name}`,
      name,
      unit: R.unit >= 0 ? str(row[R.unit]) : "",
      rest,
      restDec: r.dec[i]?.[R.rest] ?? null,
      min,
      minDec: r.dec[i]?.[R.min] ?? null,
      max,
      maxDec: r.dec[i]?.[R.max] ?? null,
      state: stateOf(rest, min, max),
    };
  });
}

/** Что изменилось между двумя отчётами. Новая позиция считается бывшей в норме. */
export function diffItems(prev: Item[], next: Item[]): Changes {
  const before = new Map(prev.map((it) => [it.key, it.state]));
  const ch: Changes = { out: [], low: [], high: [], back: [] };
  for (const it of next) {
    const was = before.get(it.key) ?? "ok";
    if (was === it.state) continue;
    if (it.state === "out") ch.out.push(it);
    // out → low — остаток подвезли, хоть и не до минимума: это не тревога
    else if (it.state === "low" && was !== "out") ch.low.push(it);
    else if (it.state === "high") ch.high.push(it);
    else if (it.state === "ok" && (was === "low" || was === "out")) ch.back.push(it);
  }
  return ch;
}

const hasChanges = (c: Changes) =>
  c.out.length + c.low.length + c.high.length + c.back.length > 0;

// ─── Текст ───

// Знаков — сколько задал формат 1С, но без хвостовых нулей: на странице
// число стоит в колонке и «32,70000» выглядит ровно, а в сообщении это шум.
// Цифры при этом не теряются — отбрасываются только нули.
const fmts = new Map<string, Intl.NumberFormat>();
function fmt(v: number, dec: Dec): string {
  const key = String(dec);
  let f = fmts.get(key);
  if (!f) {
    f = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: dec ?? 6 });
    fmts.set(key, f);
  }
  // Узкий неразрывный пробел ru-RU в телеграме на части телефонов
  // показывается квадратиком — меняем на обычный неразрывный.
  return f.format(v).replace(/ /g, " ");
}

function withUnit(v: number, dec: Dec, unit: string): string {
  return unit ? `${fmt(v, dec)} ${unit}` : fmt(v, dec);
}

function line(it: Item): string {
  const rest = withUnit(it.rest, it.restDec, it.unit);
  if ((it.state === "out" || it.state === "low") && it.min !== null) {
    return `• ${it.name} — ${rest} (min ${fmt(it.min, it.minDec)})`;
  }
  if (it.state === "high" && it.max !== null) {
    return `• ${it.name} — ${rest} (max ${fmt(it.max, it.maxDec)})`;
  }
  return `• ${it.name} — ${rest}`;
}

function section(head: string, items: Item[]): string[] {
  if (items.length === 0) return [];
  const out = [`${head} (${items.length}):`, ...items.slice(0, LIST_LIMIT).map(line)];
  if (items.length > LIST_LIMIT) out.push(`  … yana ${items.length - LIST_LIMIT} ta`);
  return ["", ...out];
}

/** «Дата отчёта: 07.12.2026» из шапки 1С. */
function reportDate(r: ParsedReport): string | null {
  for (const s of r.title) {
    const m = /\d{2}\.\d{2}\.\d{4}/.exec(s);
    if (m) return m[0];
  }
  return null;
}

export function buildMessage(
  r: ParsedReport,
  items: Item[],
  changes: Changes | null,
  daily: boolean
): { title: string; body: string } | null {
  const date = reportDate(r);
  const title = `📦 Ombor zaxiralari${date ? ` · ${date}` : ""}`;

  const lines: string[] = [];
  if (daily) {
    const c = { out: 0, low: 0, ok: 0, high: 0 };
    items.forEach((it) => c[it.state]++);
    lines.push(
      `Jami: ${items.length}`,
      `🔴 Minimumdan kam: ${c.low + c.out}${c.out ? ` (${c.out} tasi tugagan)` : ""}`,
      `🟠 Maksimumdan ortiq: ${c.high}`,
      `🟢 Me’yorida: ${c.ok}`
    );
  }

  if (changes && hasChanges(changes)) {
    if (daily) lines.push("", "Oldingi hisobotdan beri:");
    lines.push(
      ...section("⛔ Tugadi", changes.out),
      ...section("🔴 Minimumdan kam bo‘ldi", changes.low),
      ...section("🟠 Maksimumdan oshdi", changes.high),
      ...section("🟢 Me’yoriga qaytdi", changes.back)
    );
  } else if (daily) {
    // Первый отчёт вообще (сравнивать не с чем) или со вчера ничего не
    // сдвинулось — тогда хотя бы перечислим то, чего нет совсем.
    if (changes) lines.push("", "Oldingi hisobotdan beri o‘zgarish yo‘q.");
    lines.push(...section("⛔ Tugagan", items.filter((it) => it.state === "out")));
  } else {
    return null;
  }

  let body = lines.join("\n").trim();
  if (body.length > TEXT_LIMIT) {
    body = body.slice(0, body.lastIndexOf("\n", TEXT_LIMIT)) + "\n…";
  }
  return { title, body };
}

// ─── Отправка ───

async function recipients(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { isActive: true, telegramChatId: { not: null } },
    select: { id: true, role: { select: { isSuperAdmin: true, permissions: true } } },
  });
  return users
    .filter((u) =>
      can(
        { isSuperAdmin: u.role.isSuperAdmin, permissions: parsePermissions(u.role.permissions) },
        "hisobot",
        "view"
      )
    )
    .map((u) => u.id);
}

/**
 * Сообщить о свежем отчёте. Вызывается после сохранения, в фоне.
 * Никогда не бросает: отчёт уже сохранён, телеграм — дополнение.
 */
export async function alertStockReport(saved: { id: string; uploadedAt: Date }, r: ParsedReport) {
  try {
    if (!r.isStock) return;
    const ids = await recipients();
    if (ids.length === 0) return;

    const prevRow = await prisma.stockReport.findFirst({
      where: { uploadedAt: { lte: saved.uploadedAt }, NOT: { id: saved.id } },
      orderBy: { uploadedAt: "desc" },
      select: { uploadedAt: true, data: true },
    });
    const prev = prevRow ? (prevRow.data as unknown as ParsedReport) : null;

    const items = itemsOf(r);
    const changes = prev?.isStock ? diffItems(itemsOf(prev), items) : null;
    const daily = !prevRow || prevRow.uploadedAt < tashkentDayStart(saved.uploadedAt);

    const msg = buildMessage(r, items, changes, daily);
    if (!msg) return;

    await notifyTelegram(ids, {
      ...msg,
      url: "/dashboard/hisobot",
      tag: "hisobot",
    });
  } catch (err) {
    console.error("hisobot alert", err);
  }
}
