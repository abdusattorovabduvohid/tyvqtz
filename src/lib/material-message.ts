// Тексты телеграма по «Материальному отчёту»: все товары завода и
// залежавшиеся (неликвид / малоликвид). Только сборка текста — отправка в
// hisobot-alert.ts. Сумм и цен здесь нет, как и на странице.
//
// Тексты на узбекском, **жирный** — разметка notify.ts → telegramText.

import { FOLD } from "./notify";
import type { AllStock } from "./all-stock";
import {
  DEAD_MONTHS, dmy, idleQty, itemClass, SLOW_MONTHS, type IdleClass, type IdleItem, type IdleStock,
} from "./idle-stock";

export interface Material {
  all: AllStock | null;
  idle: IdleStock[];
  /** Залежавшиеся по предыдущим отчётам тех же складов — для «что нового». */
  prevIdle: IdleStock[];
}

/** Заголовок и куски текста; резать на сообщения — дело отправителя. */
export interface Draft {
  title: string;
  chunks: string[];
}

const intFmt = new Intl.NumberFormat("ru-RU");
const qtyFmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
// Узкий неразрывный пробел на части телефонов — квадратик (см. hisobot-alert).
const plain = (s: string) => s.replace(/\u202f/g, "\u00a0");
const int = (n: number) => plain(intFmt.format(n));
const qty = (n: number) => plain(qtyFmt.format(n));
const placeName = (s: string) => s || "Ombor ko‘rsatilmagan";

const ofClass = (d: IdleStock, c: IdleClass) => d.items.filter((it) => itemClass(it, d.asOf) === c);
const total = (idle: IdleStock[], c: IdleClass) => idle.reduce((n, d) => n + ofClass(d, c).length, 0);
const idKey = (it: IdleItem) => `${it.code}|${it.unit}`;

/** Числа по залежавшимся и по каким складам они известны. */
function idleCounts(idle: IdleStock[]): string[] {
  const recent = total(idle, "recent");
  return [
    `🔴 Nelikvid (${DEAD_MONTHS} oy qimirlamagan): ${int(total(idle, "dead"))}`,
    `🟠 Malolikvid (${SLOW_MONTHS} oy qimirlamagan): ${int(total(idle, "slow"))}`,
    ...(recent ? [`⚪ ${SLOW_MONTHS} oydan kam: ${int(recent)}`] : []),
    // Отчёты за период есть не по всем складам — иначе «164» прочтут как «на всём заводе».
    `Hisoblangan ombor: ${idle.map((d) => placeName(d.place)).join(", ")}`,
  ];
}

/**
 * Короткий блок для утренней сводки мин/макс. Эти отчёты загружают руками,
 * не каждый день, поэтому у чисел своя дата.
 */
export function materialBlock({ all, idle }: Material): string[] {
  const out: string[] = [];
  if (all) out.push("", `**Barcha tovarlar** (${dmy(all.asOf)} holatiga): ${int(all.items.length)}`);
  if (idle.length) out.push("", `**Yotib qolgan** (${dmy(idle[0].asOf)} holatiga)`, ...idleCounts(idle));
  return out;
}

/** Все товары: сколько всего, сколько на каждом складе, сколько залежалось. */
export function allDraft(m: Material): Draft | null {
  const { all, idle } = m;
  if (!all) return null;
  const at = all.places.map(() => 0);
  const kinds = { warehouse: 0, workshops: 0, other: 0 };
  for (const it of all.items) {
    const spots = new Set(it.where.map((w) => w[0]));
    for (const p of spots) at[p]++;
    for (const k of new Set([...spots].map((p) => all.places[p].kind))) kinds[k]++;
  }
  const empty = all.items.filter((it) => it.where.length === 0).length;
  const stores = all.places
    .map((p, i) => ({ ...p, count: at[i] }))
    .filter((p) => p.kind === "warehouse" && p.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    title: `📦 Barcha tovarlar — ${dmy(all.asOf)}`,
    chunks: [
      `Jami tovar: ${int(all.items.length)}`,
      ...(empty ? [`⛔ Tugagan: ${int(empty)}`] : []),
      // Один товар бывает и на складе, и в цехе — складывать эти числа нельзя.
      `Omborlarda bor: ${int(kinds.warehouse)}`,
      `Sexlarda bor: ${int(kinds.workshops)}`,
      ...(kinds.other ? [`Boshqa joylarda bor: ${int(kinds.other)}`] : []),
      ...section("Omborlar bo‘yicha", stores.map((p) => `${placeName(p.name)}: ${int(p.count)}`)),
      ...(idle.length ? ["", `**Yotib qolgan** (${dmy(idle[0].asOf)} holatiga)`, ...idleCounts(idle)] : []),
    ],
  };
}

// Короткий список виден целиком, длинный сворачиваем: сотни строк подряд
// вытеснили бы из чата всё остальное.
const OPEN_ROWS = 6;

/** Раздел списка: заголовок склеен с первой строкой, чтобы не остался один. */
function section(head: string, lines: string[]): string[] {
  const rows = lines.length > OPEN_ROWS ? lines.map((l) => FOLD + l) : [...lines];
  if (rows.length) rows[0] = `\n**${head}**\n${rows[0]}`;
  return rows;
}

function list(head: string, items: IdleItem[]): string[] {
  const rows = [...items]
    .sort((a, b) => a.name.localeCompare(b.name, "ru"))
    .map((it, i) => `${i + 1}. ${it.name} · ${it.code} — ${qty(idleQty(it))} ${it.unit}`.trimEnd());
  return section(`${head} — ${int(rows.length)}`, rows);
}

/** Залежавшиеся: числа и полный список, неликвид первым. */
export function idleDraft({ idle }: Material): Draft | null {
  if (!idle.length) return null;
  const many = idle.length > 1;
  const chunks = idleCounts(idle);
  for (const [c, head] of [["dead", "🔴 Nelikvid"], ["slow", "🟠 Malolikvid"]] as const) {
    for (const d of idle) chunks.push(...list(many ? `${head}, ${placeName(d.place)}` : head, ofClass(d, c)));
  }
  return { title: `🕒 Yotib qolgan tovarlar — ${dmy(idle[0].asOf)}`, chunks };
}

/**
 * Что изменилось с прошлых отчётов того же склада. Сравниваем только виды,
 * которые прошлые отчёты могли увидеть: если тогда загрузили лишь три месяца,
 * весь неликвид оказался бы «новым».
 */
function idleNews({ idle, prevIdle }: Material): string[] {
  const out: string[] = [];
  for (const d of idle) {
    const p = prevIdle.find((x) => x.place === d.place);
    if (!p) continue;
    const at = idle.length > 1 ? `, ${placeName(d.place)}` : "";
    const was = new Map(p.items.map((it) => [idKey(it), itemClass(it, p.asOf)]));
    const seen = new Set(was.values());
    const now = new Set(d.items.map(idKey));
    if (seen.has("dead")) {
      out.push(...list(`🔴 Yangi nelikvid${at}`, ofClass(d, "dead").filter((it) => was.get(idKey(it)) !== "dead")));
    }
    if (seen.has("slow")) {
      out.push(...list(`🟠 Yangi malolikvid${at}`, ofClass(d, "slow").filter((it) => !was.has(idKey(it)))));
    }
    // Ушли из списка — только если новый отчёт смотрел не короче прошлого.
    if ([...seen].every((c) => ofClass(d, c).length > 0)) {
      out.push(...list(`🟢 Harakatga keldi${at}`, p.items.filter((it) => !now.has(idKey(it)))));
    }
  }
  return out;
}

/** Сообщение после загрузки файлов: числа и только новое, без полного списка. */
export function newsDraft(m: Material, kinds: { full: boolean; period: boolean }): Draft | null {
  const news = kinds.period ? idleNews(m) : [];
  const all = kinds.full ? allDraft(m) : null;
  if (all) return { title: all.title, chunks: [...all.chunks, ...news] };
  if (!kinds.period || !m.idle.length) return null;
  return {
    title: `🕒 Yotib qolgan tovarlar — ${dmy(m.idle[0].asOf)}`,
    chunks: [...idleCounts(m.idle), ...news],
  };
}
