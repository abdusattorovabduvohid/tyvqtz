// «Материальный отчёт» 1С: разбор файла, хранение и сборка двух разделов
// страницы склада — «Все товары» и «Залежавшиеся».
//
// Вид отчёта понимаем по его дате:
//   • за один день («за 28 декабря 2026 г.») и без отбора по складам —
//     все товары завода (kind = "full");
//   • за период («за 01.07.2026 - 28.12.2026») — что за это время не
//     двигалось (kind = "period"); обычно он сделан по одному складу.
//
// Суммы и цены на сайт не попадают: цена нужна только здесь, чтобы отличить
// одну партию от другой, и хранится в базе внутри ключа партии.

import ExcelJS from "exceljs";
import JSZip from "jszip";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { toCell, withoutDrawings, type Cell } from "./hisobot";
import type { AllItem, AllStock } from "./all-stock";
import type { IdleItem, IdleStock } from "./idle-stock";
import type { PlaceKind } from "./stock";
import type { Material } from "./material-message";

type Kind = "full" | "period";

/** Неподвижная партия: код и единица общие, цена различает партии. */
interface Lot {
  place: string;
  code: string;
  name: string;
  unit: string;
  price: number;
  qty: number;
}

interface FullData {
  places: AllStock["places"];
  items: AllItem[];
}

export interface ParsedMaterial {
  kind: Kind;
  dateFrom: string;
  dateTo: string;
  /** Отбор по складам — чтобы отчёт по другому складу не заменил этот. */
  scope: string;
  data: FullData | { lots: Lot[] };
  count: number;
}

const MAX_ROWS = 30_000;
const KEEP_DAYS = 90;

const num = (v: Cell | undefined) => (typeof v === "number" ? v : 0);
const str = (v: Cell | undefined) => (v === null || v === undefined ? "" : String(v));
const round = (n: number) => Math.round(n * 1e6) / 1e6;
// «,40/1 склад (Покупные)» — запятая в начале попала из 1С.
const cleanPlace = (s: string) => s.replace(/^[,.;:\s]+/, "").replace(/[;\s]+$/, "");

const MONTHS = [
  "январ", "феврал", "март", "апрел", "ма", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр",
];
const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** «Материальный отчет за …» → даты; null — период написан непривычно. */
export function parsePeriod(title: string): { from: string; to: string } | null {
  const s = title.toLowerCase();
  const d = [...s.matchAll(/(\d{2})\.(\d{2})\.(\d{4})/g)].map((m) => iso(+m[3], +m[2], +m[1]));
  if (d.length === 2) return { from: d[0], to: d[1] };
  if (d.length === 1) return { from: d[0], to: d[0] };

  const m = /(?:(\d{1,2})\s+)?([а-я]+)\s+(\d{4})\s*г?\.?\s*$/.exec(s);
  if (!m) return null;
  // «ма» подходит и к марту, поэтому берём самую длинную основу.
  const month = MONTHS.reduce((best, b, i) => (m[2].startsWith(b) && (best < 0 || b.length > MONTHS[best].length) ? i : best), -1);
  // «Июль 2026 г. - Декабрь 2026 г.» — два месяца; такого не угадываем.
  if (month < 0 || (s.match(/\d{4}/g) ?? []).length !== 1) return null;
  const y = +m[3];
  if (m[1]) return { from: iso(y, month + 1, +m[1]), to: iso(y, month + 1, +m[1]) };
  return { from: iso(y, month + 1, 1), to: iso(y, month + 1, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()) };
}

function placeKind(name: string): PlaceKind {
  if (/^(ц\s?\d|\d+\s+цех)/i.test(name)) return "workshops";
  return /склад/i.test(name) || /^\d/.test(name) ? "warehouse" : "other";
}

// ExcelJS сверяет каждое объединение ячеек со всеми прежними, а у 1С их в
// отчёте десятки тысяч: файл на 6 тысяч строк читался больше минуты. Нам
// объединения не нужны — значение и так лежит в первой ячейке.
async function withoutMerges(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  for (const n of Object.keys(zip.files)) {
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(n)) continue;
    const xml = await zip.file(n)!.async("string");
    zip.file(n, xml.replace(/<mergeCells[\s\S]*?<\/mergeCells>/, ""));
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

/** null — это не материальный отчёт (например, «Проверка запасов»). */
export async function parseMaterial(buf: Buffer): Promise<ParsedMaterial | null> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await withoutMerges(await withoutDrawings(buf))) as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
  if (!ws) return null;

  // columnCount каждый раз обходит весь лист — считаем один раз.
  const width = ws.columnCount;
  const read = (r: number): Cell[] => {
    const row = ws.getRow(r);
    const out: Cell[] = [];
    for (let c = 1; c <= width; c++) out.push(toCell(row.getCell(c).value));
    return out;
  };

  let title = "";
  let filter = "";
  let head = 0;
  for (let r = 1; r <= Math.min(30, ws.rowCount) && !head; r++) {
    for (const v of read(r)) {
      const s = str(v);
      if (/^материальный отч[её]т/i.test(s)) title = s;
      else if (/^склады:/i.test(s)) filter = cleanPlace(s.replace(/^склады:/i, ""));
      else if (title && /^код$/i.test(s)) head = r;
    }
  }
  if (!title) return null;
  if (!head) throw new Error("Jadval sarlavhasi topilmadi");
  if (ws.rowCount > MAX_ROWS) throw new Error(`Qatorlar juda ko'p: ${ws.rowCount}`);

  const period = parsePeriod(title);
  if (!period) throw new Error(`Hisobot sanasi tushunarsiz: ${title}`);

  const top = read(head);
  const col = (re: RegExp) => top.findIndex((v) => re.test(str(v)));
  const C = {
    code: col(/^код$/i), name: col(/наименование/i), unit: col(/ед\.?\s*изм/i),
    start: col(/на начало/i), income: col(/приход/i), outcome: col(/расход/i), end: col(/на конец/i),
  };
  if (Object.values(C).some((c) => c < 0)) throw new Error("Hisobot ustunlari to'liq emas");

  const places: AllStock["places"] = [];
  const placeAt = new Map<string, number>();
  const items = new Map<string, { name: string; at: Map<string, [number, string, number]> }>();
  const lots: Lot[] = [];
  let place = filter;
  let sum = 0;
  let total: number | null = null;

  for (let r = head + 2; r <= ws.rowCount; r++) {
    const row = read(r);
    if (/^итого$/i.test(str(row[C.code]))) {
      total = num(row[C.end]);
      break;
    }
    const unit = str(row[C.unit]);
    if (!unit) {
      // Строка без единицы — заголовок склада, цеха или договора.
      if (row.some((v) => v !== null)) place = cleanPlace(str(row[C.name]));
      continue;
    }
    const code = str(row[C.code]);
    const name = str(row[C.name]);
    const qty = num(row[C.end]);
    sum += qty;

    let p = placeAt.get(place);
    if (p === undefined) {
      p = places.length;
      placeAt.set(place, p);
      places.push({ name: place, kind: placeKind(place) });
    }
    let it = items.get(code);
    if (!it) items.set(code, (it = { name, at: new Map() }));
    const k = `${p}|${unit}`;
    it.at.set(k, [p, unit, (it.at.get(k)?.[2] ?? 0) + qty]);

    // Кол-во и сумма стоят рядом: у «Прихода» это две колонки подряд.
    const moved = [C.income, C.income + 1, C.outcome, C.outcome + 1].some((c) => num(row[c]) !== 0);
    const startQty = num(row[C.start]);
    if (!moved && qty > 0 && startQty > 0) {
      lots.push({ place, code, name, unit, price: Math.round((num(row[C.start + 1]) / startQty) * 10) / 10, qty });
    }
  }

  if (items.size === 0) throw new Error("Faylda tovarlar topilmadi");
  // Не сошлось с «Итого» из 1С — прочитали файл неверно; такое не показываем.
  if (total === null || Math.abs(total - sum) > 0.01) {
    throw new Error("Tovarlar yig'indisi 1C dagi «Итого» bilan mos kelmadi");
  }

  const meta = { dateFrom: period.from, dateTo: period.to, scope: filter };
  if (period.from !== period.to) {
    return { ...meta, kind: "period", data: { lots }, count: lots.length };
  }
  if (filter) throw new Error("Bir kunlik hisobot barcha omborlar bo'yicha bo'lishi kerak");
  const list = [...items].map<AllItem>(([code, it]) => ({
    code,
    name: it.name,
    where: [...it.at.values()].map<[number, string, number]>(([p, u, q]) => [p, u, round(q)]).filter((w) => w[2] !== 0),
  }));
  return { ...meta, kind: "full", data: { places, items: list }, count: list.length };
}

// ─── Хранение ───

/** true — такого отчёта ещё не было; false — перезаписали тот же самый. */
export async function saveMaterial(fileName: string, m: ParsedMaterial): Promise<boolean> {
  const same = { kind: m.kind, scope: m.scope, dateFrom: m.dateFrom, dateTo: m.dateTo };
  const [replaced] = await prisma.$transaction([
    // Тот же отчёт загрузили ещё раз — заменяем, а не копим копии.
    prisma.materialReport.deleteMany({ where: same }),
    prisma.materialReport.create({
      data: { ...same, fileName, data: m.data as unknown as Prisma.InputJsonValue },
    }),
    // Чистим только свой вид: новый «за день» не должен унести старый «за период».
    prisma.materialReport.deleteMany({
      where: { kind: m.kind, uploadedAt: { lt: new Date(Date.now() - KEEP_DAYS * 24 * 3600_000) } },
    }),
  ]);
  return replaced.count === 0;
}

export async function loadMaterial(): Promise<Material> {
  const [full, periods] = await Promise.all([
    prisma.materialReport.findFirst({
      where: { kind: "full" },
      orderBy: [{ dateTo: "desc" }, { uploadedAt: "desc" }],
    }),
    prisma.materialReport.findMany({
      where: { kind: "period" },
      orderBy: [{ dateTo: "desc" }, { uploadedAt: "desc" }],
      take: 12,
    }),
  ]);
  const all = full ? { asOf: full.dateTo, ...(full.data as unknown as FullData) } : null;
  const reports = periods.map((p) => ({
    from: p.dateFrom, to: p.dateTo, lots: (p.data as unknown as { lots: Lot[] }).lots,
  }));
  const idle = buildIdle(reports, all);
  // Прошлое состояние: те же отчёты без самых свежих — у каждого склада своих.
  const asOf = new Map(idle.map((d) => [d.place, d.asOf]));
  const older = reports.map((r) => ({ ...r, lots: r.lots.filter((l) => r.to < (asOf.get(l.place) ?? "")) }));
  return { all, idle, prevIdle: buildIdle(older, null) };
}

/**
 * Залежавшиеся по складам. Берём отчёты с самой поздней общей датой конца:
 * что есть в отчёте «с июля» — лежит с июля, чего там нет, но есть в отчёте
 * «с октября» — с октября.
 */
export function buildIdle(
  reports: { from: string; to: string; lots: Lot[] }[],
  all: AllStock | null
): IdleStock[] {
  const byPlace = new Map<string, { from: string; to: string; lots: Lot[] }[]>();
  for (const r of reports) {
    const split = new Map<string, Lot[]>();
    for (const l of r.lots) {
      const list = split.get(l.place);
      if (list) list.push(l);
      else split.set(l.place, [l]);
    }
    for (const [place, lots] of split) {
      byPlace.set(place, [...(byPlace.get(place) ?? []), { from: r.from, to: r.to, lots }]);
    }
  }

  const out: IdleStock[] = [];
  for (const [place, list] of byPlace) {
    const asOf = list.reduce((m, r) => (r.to > m ? r.to : m), "");
    const items = new Map<string, IdleItem>();
    const known = new Map<string, number>(); // партия → сколько уже учтено более старыми отчётами
    for (const r of list.filter((x) => x.to === asOf).sort((a, b) => a.from.localeCompare(b.from))) {
      const now = new Map<string, { lot: Lot; qty: number }>();
      for (const lot of r.lots) {
        const k = `${lot.code}|${lot.unit}|${lot.price}`;
        const e = now.get(k);
        if (e) e.qty += lot.qty;
        else now.set(k, { lot, qty: lot.qty });
      }
      for (const [k, { lot, qty }] of now) {
        const fresh = round(qty - (known.get(k) ?? 0));
        if (fresh <= 0) continue;
        known.set(k, qty);
        const id = `${lot.code}|${lot.unit}`;
        let it = items.get(id);
        if (!it) items.set(id, (it = { code: lot.code, name: lot.name, unit: lot.unit, store: 0, lots: [] }));
        const last = it.lots.at(-1);
        if (last?.before === r.from) last.qty = round(last.qty + fresh);
        else it.lots.push({ before: r.from, qty: fresh });
      }
    }

    // Сколько всего на этом складе — только если полный отчёт за ту же дату.
    const p = all?.asOf === asOf ? all.places.findIndex((x) => x.name === place) : -1;
    if (all && p >= 0) {
      const store = new Map<string, number>();
      for (const it of all.items) for (const w of it.where) if (w[0] === p) store.set(`${it.code}|${w[1]}`, w[2]);
      for (const [id, it] of items) it.store = store.get(id) ?? 0;
    }
    if (items.size) out.push({ asOf, place, items: [...items.values()] });
  }
  return out.sort((a, b) => b.items.length - a.items.length);
}
