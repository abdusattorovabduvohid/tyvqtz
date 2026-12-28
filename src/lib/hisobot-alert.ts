// Телеграм-сводка по отчёту склада: что закончилось, что ушло ниже минимума,
// что перевалило за максимум.
//
// Шлём, когда с завода пришёл новый отчёт, и сравниваем его с предыдущим:
//   · первый отчёт за день — сводка цифр, изменения и полный список того,
//     чего на складе нет совсем;
//   · повторный за день (1С пересохранила файл) — только изменения, а если
//     их нет — молчим, чтобы не слать одно и то же по пять раз;
//   · по кнопке на странице склада (суперадмин) — полная сводка по
//     последнему отчёту, когда угодно.
//
// Отдельно — «Материальный отчёт» (все товары, неликвид и малоликвид): числа
// идут в утренней сводке, а после загрузки файла или по кнопке — своим
// сообщением. Тексты — material-message.ts.
//
// Списки не обрезаем: директору нужна вся картина, а не «и ещё 83». Если
// текст не влезает в одно сообщение телеграма, режем его на несколько по
// границе позиции.
//
// Получатели — те, кто и так видит страницу склада (роль с «hisobot → view»,
// суперадмин) и подключил телеграм. Остальным складские цифры не уходят.
//
// Тексты на узбекском, как и остальные уведомления (см. notify.ts).
// **жирный** — разметка notify.ts → telegramText.

import { prisma } from "./db";
import { FOLD, notifyTelegram } from "./notify";
import { can, parsePermissions } from "./permissions";
import { tashkentDayStart } from "./security-alert";
import { stockState, type StockState } from "./stock";
import { loadMaterial } from "./material";
import { allDraft, idleDraft, materialBlock, newsDraft, type Draft } from "./material-message";
import type { Cell, Dec, ParsedReport } from "./hisobot";

export type { StockState };

export interface Item {
  key: string;
  code: string;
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

/** Позиция нового отчёта и она же в предыдущем. */
export interface Change {
  it: Item;
  prev: Item;
}

export interface Changes {
  /** Закончились: было что-то, стало 0. */
  out: Change[];
  /** Ушли ниже минимума (из нормы или из «много»). */
  low: Change[];
  /** Перевалили за максимум. */
  high: Change[];
  /** Вернулись в норму из «мало» или «нет» — потому что остаток вырос. */
  back: Change[];
}

/** Что известно об отчётах помимо самих строк. */
export interface MessageMeta {
  /** Когда 1С сохранила этот отчёт. */
  at: Date | null;
  /** Предыдущий отчёт; null — его нет. */
  prev: { at: Date; count: number } | null;
  /** Блок про все товары и залежавшиеся — только в полную сводку. */
  material?: string[];
}

// Телеграм не принимает сообщения длиннее 4096 символов (считается видимый
// текст). Берём с запасом: экранирование и заголовок тоже занимают место.
const PART_LIMIT = 3800;
// Больше частей не шлём: если изменений на десять сообщений, значит в 1С
// поменяли сам отчёт, и читать это надо на сайте.
const MAX_PARTS = 10;
// Пауза между частями: телеграм не любит пачку сообщений в один чат.
const PART_PAUSE_MS = 1100;
// Сравнивать имеет смысл, только если хотя бы половина позиций нового
// отчёта была и в старом. Иначе в 1С поменяли состав отчёта (так было
// 11.12: 145 позиций → 377), и «изменения» оказались бы просто новыми
// строками.
const MIN_OVERLAP = 0.5;

const num = (v: Cell) => (typeof v === "number" ? v : null);
const str = (v: Cell) => (v === null ? "" : String(v));
const round = (n: number) => Math.round(n * 1e9) / 1e9;
const maxDec = (a: Dec, b: Dec): Dec => (a === null || b === null ? null : Math.max(a, b));
// Отступ второй строки позиции. Неразрывные пробелы: обычные в начале
// строки некоторые клиенты телеграма съедают.
const INDENT = "   ";

// Состояние — то же, что на странице (stock.ts → stockState): пустой
// остаток в 1С — ноль, «ошибка конвертации» — неизвестно.
export function itemsOf(r: ParsedReport): Item[] {
  if (!r.isStock) return [];
  const R = r.roles;
  return r.rows.map((row, i) => {
    // у «неизвестно» rest = 0 только для порядка: в текст он не идёт
    const rest = num(row[R.rest]) ?? 0;
    const min = num(row[R.min]);
    const max = num(row[R.max]);
    const code = R.code >= 0 ? str(row[R.code]) : "";
    const name = str(row[R.name]);
    return {
      // Код у 1С уникален, но на всякий случай добавляем название: две
      // позиции с пустым кодом не должны слипнуться в одну.
      key: `${code}|${name}`,
      code,
      name,
      unit: R.unit >= 0 ? str(row[R.unit]) : "",
      rest,
      restDec: r.dec[i]?.[R.rest] ?? null,
      min,
      minDec: r.dec[i]?.[R.min] ?? null,
      max,
      maxDec: r.dec[i]?.[R.max] ?? null,
      state: stockState(row[R.rest], row[R.min], row[R.max]),
    };
  });
}

/**
 * Что изменилось между двумя отчётами. null — сравнивать нельзя: отчёты
 * про разное (см. MIN_OVERLAP).
 *
 * Позиции, которой не было в старом отчёте, изменением не считаем: она не
 * «закончилась», её просто раньше не показывали.
 */
export function diffItems(prev: Item[], next: Item[]): Changes | null {
  const before = new Map(prev.map((it) => [it.key, it]));
  const common = next.filter((it) => before.has(it.key)).length;
  if (next.length === 0 || common < next.length * MIN_OVERLAP) return null;

  const ch: Changes = { out: [], low: [], high: [], back: [] };
  for (const it of next) {
    const p = before.get(it.key);
    if (!p || p.state === it.state) continue;
    // «Неизвестно» с любой стороны — не изменение: из ошибки 1С нельзя
    // заключить, что позиция закончилась или вернулась в норму.
    if (p.state === "unknown" || it.state === "unknown") continue;
    const c = { it, prev: p };
    if (it.state === "out") ch.out.push(c);
    // out → low — остаток подвезли, хоть и не до минимума: это не тревога
    else if (it.state === "low" && p.state !== "out") ch.low.push(c);
    else if (it.state === "high") ch.high.push(c);
    // «Вернулась в норму» — только если остаток правда вырос. Если в 1С
    // просто опустили минимум, на складе ничего не прибавилось.
    else if (it.state === "ok" && (p.state === "low" || p.state === "out") && it.rest > p.rest) {
      ch.back.push(c);
    }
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

// Время — по Ташкенту, сервер живёт по UTC. «12.12.2026, 08:00».
const whenFmt = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateFmt = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/**
 * Позиция в две строки:
 *   1. Сифон для раковины · 846264
 *      Qoldiq: 0 шт. (oldin 11) · Min: 50 · Yetishmaydi: 50 шт.
 */
function itemLines(n: number, it: Item, prev: Item | null, mark = ""): string {
  const u = it.unit ? ` ${it.unit}` : "";
  const head = `${n}. ${it.name}${it.code ? ` · ${it.code}` : ""}${mark ? ` — ${mark}` : ""}`;
  const was = prev && prev.rest !== it.rest ? ` (oldin ${fmt(prev.rest, prev.restDec)})` : "";
  const facts = [`Qoldiq: ${fmt(it.rest, it.restDec)}${u}${was}`];
  if ((it.state === "out" || it.state === "low") && it.min !== null && it.min > 0) {
    facts.push(
      `Min: ${fmt(it.min, it.minDec)}`,
      `Yetishmaydi: ${fmt(round(it.min - it.rest), maxDec(it.minDec, it.restDec))}${u}`
    );
  } else if (it.state === "high" && it.max !== null) {
    facts.push(
      `Max: ${fmt(it.max, it.maxDec)}`,
      `Ortiqcha: ${fmt(round(it.rest - it.max), maxDec(it.maxDec, it.restDec))}${u}`
    );
  } else if (it.min !== null && it.min > 0) {
    facts.push(`Min: ${fmt(it.min, it.minDec)}`);
  }
  return `${head}\n${INDENT}${facts.join(" · ")}`;
}

/**
 * Раздел: пустая строка, заголовок и позиции. Заголовок склеен с первой
 * позицией, чтобы при разрезке на сообщения он не остался висеть в конце.
 */
function section(head: string, rows: { it: Item; prev: Item | null; mark?: string }[]): string[] {
  if (rows.length === 0) return [];
  const out = rows.map((r, i) => itemLines(i + 1, r.it, r.prev, r.mark));
  out[0] = `\n**${head} — ${rows.length}**\n${out[0]}`;
  return out;
}

/** «Дата отчёта: 07.12.2026» из шапки 1С. */
function reportDate(r: ParsedReport): string | null {
  for (const s of r.title) {
    const m = /\d{2}\.\d{2}\.\d{4}/.exec(s);
    if (m) return m[0];
  }
  return null;
}

// Куски текста → сообщения не длиннее PART_LIMIT. Кусок (позиция) не рвём.
// Метка свёрнутого списка до телеграма не доходит — в длину не считаем.
const sizeOf = (s: string) => s.replaceAll(FOLD, "").length;
function pack(chunks: string[], limit: number): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const c of chunks) {
    const next = cur ? `${cur}\n${c}` : c;
    if (sizeOf(next) > limit && cur) {
      parts.push(cur);
      cur = c.replace(/^\n+/, "");
    } else {
      cur = next;
    }
  }
  if (cur) parts.push(cur);
  return parts;
}

export function buildMessage(
  r: ParsedReport,
  items: Item[],
  changes: Changes | null,
  daily: boolean,
  meta: MessageMeta
): { title: string; parts: string[] } | null {
  // Сравнить не с чем (первый отчёт или в 1С поменяли состав) — шлём как
  // утреннюю сводку, даже если днём: иначе человек не узнает ничего.
  if (!changes) daily = true;
  if (!daily && !(changes && hasChanges(changes))) return null;

  const date = reportDate(r) ?? (meta.at ? dateFmt.format(meta.at) : null);
  const title = daily
    ? `📦 Ombor zaxiralari${date ? ` — ${date}` : ""}`
    : "📦 Ombor zaxiralari — hisobot yangilandi";

  const chunks: string[] = [];
  if (meta.at) chunks.push(`1C hisoboti: ${whenFmt.format(meta.at)}`);
  if (!meta.prev) {
    chunks.push("Oldingi hisobot yo‘q — solishtirilmadi.");
  } else if (!changes) {
    chunks.push(
      `Solishtirilmadi: ${whenFmt.format(meta.prev.at)} dagi hisobotda boshqa pozitsiyalar ` +
        `(${meta.prev.count} ta, hozir ${items.length} ta).`
    );
  } else {
    chunks.push(`Solishtirildi: ${whenFmt.format(meta.prev.at)} dagi hisobot bilan`);
  }

  if (daily) {
    const c = { unknown: 0, out: 0, low: 0, ok: 0, high: 0, none: 0 };
    items.forEach((it) => c[it.state]++);
    chunks.push(
      "",
      "**Umumiy holat**",
      `Jami pozitsiya: ${items.length}`,
      `⛔ Tugagan: ${c.out}`,
      `🔴 Minimumdan kam: ${c.low}`,
      `🟠 Maksimumdan ortiq: ${c.high}`,
      `🟢 Me’yorida: ${c.ok}`,
      ...(c.none ? [`⚪ Min/maks belgilanmagan: ${c.none}`] : []),
      ...(c.unknown ? [`⚠️ 1C hisoblay olmadi: ${c.unknown}`] : []),
      ...(meta.material ?? [])
    );
  }

  const ch = changes ?? { out: [], low: [], high: [], back: [] };
  const pairs = (list: Change[]) => list.map((c) => ({ it: c.it, prev: c.prev }));

  // Днём «закончилось» — отдельным разделом. Утром оно входит в полный
  // список того, чего нет, с пометкой — чтобы одна позиция не шла дважды.
  if (!daily) chunks.push(...section("⛔ Qoldig‘i tugadi", pairs(ch.out)));
  chunks.push(
    ...section("🔴 Minimumdan kam bo‘ldi", pairs(ch.low)),
    ...section("🟠 Maksimumdan oshdi", pairs(ch.high)),
    ...section("🟢 Me’yoriga qaytdi", pairs(ch.back))
  );

  if (daily) {
    if (changes && !hasChanges(changes)) {
      chunks.push("", "Oldingi hisobotga nisbatan o‘zgarish yo‘q.");
    }
    // Сначала то, что закончилось с прошлого отчёта, потом остальное —
    // в порядке 1С.
    const fresh = new Map(ch.out.map((c) => [c.it.key, c.prev]));
    const none = items.filter((it) => it.state === "out");
    const rows = [
      ...none.filter((it) => fresh.has(it.key)).map((it) => ({ it, prev: fresh.get(it.key) ?? null, mark: "yangi tugagan" })),
      ...none.filter((it) => !fresh.has(it.key)).map((it) => ({ it, prev: null })),
    ];
    chunks.push(...section("⛔ Qoldig‘i yo‘q", rows));

    // Позиции, где 1С вместо остатка написала ошибку: их надо поправить в
    // 1С (единицы измерения), иначе ни мы, ни 1С не знаем, сколько их.
    // Пояснение — один раз под заголовком, позиции — по строке.
    const unknown = items.filter((it) => it.state === "unknown");
    if (unknown.length) {
      const lines = unknown.map((it, i) => `${i + 1}. ${it.name}${it.code ? ` · ${it.code}` : ""}`);
      lines[0] =
        `\n**⚠️ 1C qoldiqni hisoblay olmadi — ${unknown.length}**\n` +
        "1C «ошибка конвертации» yozgan: mahsulot 1C’da turli o‘lchov birliklarida kiritilgan. " +
        "1C’da tuzatish kerak.\n" +
        lines[0];
      chunks.push(...lines);
    }
  }

  return finish({ title, chunks });
}

/** Текст → сообщения телеграма: не длиннее лимита и не больше MAX_PARTS. */
export function finish({ title, chunks }: Draft): { title: string; parts: string[] } {
  let parts = pack(chunks, PART_LIMIT - title.length - 20);
  if (parts.length > MAX_PARTS) {
    parts = parts.slice(0, MAX_PARTS);
    parts[MAX_PARTS - 1] += "\n\n… davomi saytda: «Ochish» tugmasi.";
  }
  return { title, parts };
}

// ─── Отправка ───

/** Кому уходит сводка: id сотрудников. */
export async function stockRecipients(): Promise<string[]> {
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

/** Сообщение, разрезанное на части, — в телеграм по порядку. */
export async function sendParts(
  userIds: string[],
  msg: { title: string; parts: string[] },
  // сразу в «мин/макс»: сводка о нём, а страница открывается на всех товарах
  url = "/dashboard/hisobot?bolim=nazorat"
): Promise<void> {
  const n = msg.parts.length;
  for (let i = 0; i < n; i++) {
    if (i > 0) await new Promise((res) => setTimeout(res, PART_PAUSE_MS));
    await notifyTelegram(userIds, {
      title: n === 1 ? msg.title : i === 0 ? `${msg.title} (1/${n})` : `${msg.title} (davomi ${i + 1}/${n})`,
      body: msg.parts[i],
      // кнопка «Ochish» — только под последней частью, а не под каждой
      url: i === n - 1 ? url : undefined,
      tag: "hisobot",
    });
  }
}

type SavedReport = { id: string; uploadedAt: Date; fileModifiedAt: Date | null };

/**
 * Сообщение по отчёту: сравниваем с предыдущим отчётом. full — полная
 * сводка, как утренняя, даже если это не первый отчёт за день.
 */
async function composeMessage(saved: SavedReport, r: ParsedReport, full: boolean) {
  const prevRow = await prisma.stockReport.findFirst({
    where: { uploadedAt: { lte: saved.uploadedAt }, NOT: { id: saved.id } },
    orderBy: { uploadedAt: "desc" },
    select: { uploadedAt: true, fileModifiedAt: true, data: true },
  });
  const prev = prevRow ? (prevRow.data as unknown as ParsedReport) : null;
  const prevItems = prev?.isStock ? itemsOf(prev) : null;

  const items = itemsOf(r);
  const changes = prevItems ? diffItems(prevItems, items) : null;
  const daily = full || !prevRow || prevRow.uploadedAt < tashkentDayStart(saved.uploadedAt);

  // Без этого блока сводка всё равно нужна: сбой в нём её не отменяет.
  const material = daily
    ? await loadMaterial().then(materialBlock).catch((err) => {
        console.error("hisobot alert: material", err);
        return [];
      })
    : [];

  return buildMessage(r, items, changes, daily, {
    material,
    at: saved.fileModifiedAt ?? saved.uploadedAt,
    prev: prevRow
      ? { at: prevRow.fileModifiedAt ?? prevRow.uploadedAt, count: prevItems?.length ?? 0 }
      : null,
  });
}

/**
 * Сообщить о свежем отчёте. Вызывается после сохранения, в фоне.
 * Никогда не бросает: отчёт уже сохранён, телеграм — дополнение.
 */
export async function alertStockReport(saved: SavedReport, r: ParsedReport) {
  try {
    if (!r.isStock) return;
    const ids = await stockRecipients();
    if (ids.length === 0) return;

    const msg = await composeMessage(saved, r, false);
    if (msg) await sendParts(ids, msg);
  } catch (err) {
    console.error("hisobot alert", err);
  }
}

/**
 * Сводка по последнему отчёту — по кнопке на странице склада, в любое
 * время (днём директору нужна картина, а новый отчёт 1С шлёт раз в утро).
 * Всегда полная, как утренняя. null — отчёта склада нет. Ошибки не глотает:
 * их надо показать тому, кто нажал.
 */
export async function sendLatestStockSummary(): Promise<{ recipients: number; parts: number } | null> {
  const row = await prisma.stockReport.findFirst({
    orderBy: { uploadedAt: "desc" },
    select: { id: true, uploadedAt: true, fileModifiedAt: true, data: true },
  });
  const r = row ? (row.data as unknown as ParsedReport) : null;
  if (!row || !r?.isStock) return null;

  const ids = await stockRecipients();
  if (ids.length === 0) return { recipients: 0, parts: 0 };

  const msg = await composeMessage(row, r, true);
  if (!msg) return null;
  await sendParts(ids, msg);
  return { recipients: ids.length, parts: msg.parts.length };
}

/**
 * Сообщение по «Материальному отчёту»: all — все товары, idle — полный
 * список неликвида и малоликвида, news — после загрузки файлов (числа и что
 * изменилось). null — таких отчётов ещё не загружали.
 */
export async function sendMaterial(
  what: "all" | "idle" | { full: boolean; period: boolean }
): Promise<{ recipients: number; parts: number } | null> {
  const m = await loadMaterial();
  const draft = what === "all" ? allDraft(m) : what === "idle" ? idleDraft(m) : newsDraft(m, what);
  if (!draft) return null;

  const ids = await stockRecipients();
  if (ids.length === 0) return { recipients: 0, parts: 0 };

  const msg = finish(draft);
  const all = what === "all" || (typeof what === "object" && what.full);
  await sendParts(ids, msg, `/dashboard/hisobot?bolim=${all ? "hammasi" : "yotgan"}`);
  return { recipients: ids.length, parts: msg.parts.length };
}
