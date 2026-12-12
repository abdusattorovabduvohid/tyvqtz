// Отчёт склада из 1С: разбор Excel-файла, хранение и проверка ключа.
//
// Разбор рассчитан на отчёты 1С вообще, а «Проверку запасов» узнаёт по
// колонкам минимального, максимального запаса и остатка — тогда страница
// показывает позиции ниже минимума и выше максимума.
//
// Числа показываем ровно так, как их видно в Excel: сколько знаков после
// запятой задаёт формат ячейки (у 1С он свой у каждой — «0.000», «#,##0.00000»).

import ExcelJS from "exceljs";
import JSZip from "jszip";
import { createHash, timingSafeEqual } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { getSetting, HISOBOT_KEY_HASH } from "./settings";

export type Cell = string | number | null;
/** Знаков после запятой у числа; null — формат «Общий», показываем как есть. */
export type Dec = number | null;

/** Номера колонок по смыслу; -1 — такой колонки в отчёте нет. */
export interface Roles {
  num: number;
  code: number;
  name: number;
  unit: number;
  min: number;
  max: number;
  rest: number;
  workshops: number;
  /** «Итого» по складам — последняя колонка разбивки. */
  whTotal: number;
}

export interface ParsedReport {
  sheet: string;
  /** Строки над шапкой: «Дата отчёта: 07.12.2026», «Организация: …». */
  title: string[];
  columns: string[];
  /** Колонка целиком из чисел — выравниваем вправо. */
  numeric: boolean[];
  /** Колонка из разбивки под вторым этажом шапки — у «Проверки запасов» это склады. */
  group: boolean[];
  roles: Roles;
  /** Это «Проверка запасов»: есть мин., макс. запас, остаток и номенклатура. */
  isStock: boolean;
  rows: Cell[][];
  dec: Dec[][];
  /** Строка «Итого» из самого файла, если она там есть. */
  total: Cell[] | null;
  totalDec: Dec[] | null;
}

export interface Report extends ParsedReport {
  fileName: string;
  /** Когда 1С сохранила файл (ISO), если скрипт это сообщил. */
  fileModifiedAt: string | null;
  /** Когда файл дошёл до сайта (ISO). */
  uploadedAt: string;
}

// Больше строк складской отчёт не содержит; если пришло больше — это не тот
// файл, и рисовать такую таблицу на телефоне всё равно нельзя.
const MAX_ROWS = 20_000;

// Сколько дней храним выгрузки. Страница показывает последнюю, остальное —
// на случай разбирательств «а что было в отчёте во вторник».
const KEEP_DAYS = 90;

const TOTAL_RE = /^(итого|всего|jami|жами)/i;

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

const str = (v: Cell) => (v === null ? "" : String(v));
const filled = (row: Cell[]) => row.filter((v) => v !== null).length;
const hasNumber = (row: Cell[]) => row.some((v) => typeof v === "number");
// Сумма дробных остатков: 0.1 + 0.2 не должно превращаться в 0.30000000000000004.
// 1e-9 — с запасом против самых длинных форматов 1С (шесть знаков).
const round = (n: number) => Math.round(n * 1e9) / 1e9;

// Значение ячейки ExcelJS → строка, число или пусто.
function toCell(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    // В 1С названия часто с двойными пробелами («Вентиль  бронзовый»), и
    // поиск по «Вентиль бронзовый» их бы не нашёл.
    const s = v.replace(/\s+/g, " ").trim();
    return s === "" ? null : s;
  }
  if (typeof v === "boolean") return v ? "1" : "0";
  if (v instanceof Date) {
    // Даты Excel хранит без часового пояса, ExcelJS отдаёт их как UTC.
    return `${pad(v.getUTCDate())}.${pad(v.getUTCMonth() + 1)}.${v.getUTCFullYear()}`;
  }
  if ("richText" in v) return toCell(v.richText.map((p) => p.text).join(""));
  if ("error" in v) return null;
  if ("formula" in v || "sharedFormula" in v) {
    return toCell((v as { result?: ExcelJS.CellValue }).result ?? null);
  }
  if ("text" in v) return toCell(v.text as ExcelJS.CellValue);
  return null;
}

// Знаков после запятой по формату Excel: «#,##0.00000» → 5, «0» → 0,
// «Общий» → null. Смотрим только первую секцию — она для положительных чисел.
function decimalsOf(fmt: string | undefined): Dec {
  if (!fmt || /^general$/i.test(fmt)) return null;
  const section = fmt.split(";")[0].replace(/"[^"]*"/g, "");
  const m = /\.([0#?]+)/.exec(section);
  return m ? m[1].length : 0;
}

// 1С кладёт в файл пустой лист рисунков, записанный без префикса xdr:.
// ExcelJS такой не узнаёт и падает на загрузке целиком («reading 'anchors'»).
// Рисунки нам не нужны, поэтому подменяем их пустыми — в правильной записи.
const EMPTY_DRAWING =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"' +
  ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"/>';

async function withoutDrawings(buf: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buf);
  const drawings = Object.keys(zip.files).filter((n) =>
    /^xl\/drawings\/drawing\d+\.xml$/.test(n)
  );
  if (drawings.length === 0) return buf;
  for (const n of drawings) zip.file(n, EMPTY_DRAWING);
  return zip.generateAsync({ type: "nodebuffer" });
}

interface RawRow {
  cells: Cell[];
  dec: Dec[];
}

// Строка листа: значения и знаки после запятой. Объединённые ячейки ExcelJS
// отдаёт значением главной ячейки во всех частях — из-за этого
// «Номенклатура», растянутая на две колонки, превратилась бы в две колонки.
// Поэтому повторы обнуляем, а для шапки (spread) наоборот растягиваем
// подпись на всю объединённую область: «Остаток» над «Кол-во | Сумма».
function readRow(ws: ExcelJS.Worksheet, r: number, width: number, spread = false): RawRow {
  const row = ws.getRow(r);
  const cells: Cell[] = [];
  const dec: Dec[] = [];
  for (let c = 1; c <= width; c++) {
    const cell = row.getCell(c);
    const isPart = cell.isMerged && cell.master.address !== cell.address;
    const v = isPart && !spread ? null : toCell(cell.value);
    cells.push(v);
    dec.push(typeof v === "number" ? decimalsOf(cell.numFmt) : null);
  }
  return { cells, dec };
}

// Строки над шапкой. У 1С это «Параметры: Дата отчёта: 07.12.2026 0:00:00»,
// «Организация: …», а также пустые «Склады:», «Счета:» — их выбрасываем.
function cleanTitle(lines: string[]): string[] {
  return lines
    .map((s) =>
      s
        .replace(/^Параметры:\s*/i, "")
        .replace(/\s0:00:00\b/, "")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter((s) => s && !/:\s*$/.test(s));
}

const maxDec = (a: Dec, b: Dec): Dec => (a === null || b === null ? null : Math.max(a, b));

// «Проверка запасов» выводит позицию отдельной строкой на каждый склад:
// провод ПуГВ 1,5 — строка со складом 40/1 и строка со складом 18, а код,
// минимум, максимум и общий остаток в них одинаковые. Склеиваем такие строки
// в одну, складывая колонки складов. Склеиваем, только если совпадает всё,
// кроме складов и номера: позиции с одним кодом, но разными партиями
// останутся раздельными.
function mergeByItem(columns: string[], group: boolean[], rows: RawRow[]): RawRow[] {
  const key = columns.findIndex((c) => /^код$/i.test(c));
  if (key < 0 || !group.some(Boolean)) return rows;
  const num = columns.findIndex((c) => /^№/.test(c));
  const attrs = columns.map((_, c) => c).filter((c) => !group[c] && c !== num);

  const byItem = new Map<string, RawRow>();
  const out: RawRow[] = [];
  for (const row of rows) {
    const sig = JSON.stringify(attrs.map((c) => row.cells[c]));
    const prev = byItem.get(sig);
    if (!prev) {
      const copy = { cells: [...row.cells], dec: [...row.dec] };
      byItem.set(sig, copy);
      out.push(copy);
      continue;
    }
    for (let c = 0; c < row.cells.length; c++) {
      if (!group[c]) continue;
      const a = prev.cells[c];
      const b = row.cells[c];
      if (typeof a === "number" && typeof b === "number") {
        prev.cells[c] = round(a + b);
        // У суммы столько знаков, сколько у самого точного слагаемого:
        // 7355 + 0,403 + 11,92 = 7 368,077.
        prev.dec[c] = maxDec(prev.dec[c], row.dec[c]);
      } else if (a === null) {
        prev.cells[c] = b;
        prev.dec[c] = row.dec[c];
      }
    }
  }
  if (num >= 0) {
    out.forEach((row, i) => {
      row.cells[num] = i + 1;
      row.dec[num] = 0;
    });
  }
  return out;
}

export async function parseReport(buf: Buffer): Promise<ParsedReport> {
  const wb = new ExcelJS.Workbook();
  // ExcelJS типизирован под старый Buffer, а Node 22 отдаёт Buffer<ArrayBuffer>.
  await wb.xlsx.load((await withoutDrawings(buf)) as unknown as ExcelJS.Buffer);

  const ws = wb.worksheets.find((w) => w.actualRowCount > 0);
  if (!ws) throw new Error("Faylda ma'lumot yo'q");

  const width = ws.columnCount;
  const height = ws.rowCount;
  if (height > MAX_ROWS) throw new Error(`Qatorlar juda ko'p: ${height}`);

  const grid: RawRow[] = [];
  for (let r = 1; r <= height; r++) grid.push(readRow(ws, r, width));

  // Шапка — первая строка, заполненная хотя бы на 60% от самой широкой.
  // Над ней у 1С идут параметры отчёта — по одной-две ячейки в строке.
  const widest = Math.max(...grid.slice(0, 50).map((r) => filled(r.cells)));
  const need = Math.max(2, Math.ceil(widest * 0.6));
  const h = grid.findIndex((r) => filled(r.cells) >= need);
  if (h < 0) throw new Error("Jadval sarlavhasi topilmadi");

  const top = grid[h].cells;
  // «,40/1 склад (Покупные)» — запятая в начале попала из 1С, убираем.
  let labels = readRow(ws, h + 1, width, true).cells.map((v) =>
    str(v).replace(/^[,.;:\s]+/, "")
  );

  // Двухэтажная шапка: следующая строка — тоже подписи (без чисел), а числа
  // начинаются только после неё.
  const next = grid[h + 1]?.cells;
  const twoLevel =
    !!next &&
    !hasNumber(next) &&
    filled(next) >= 2 &&
    !!grid[h + 2] &&
    hasNumber(grid[h + 2].cells);
  const sub = twoLevel ? next.map(str) : null;
  const start = twoLevel ? h + 2 : h + 1;

  // Если второй этаж везде одинаковый («Остаток склада» над каждым складом),
  // он ничего не добавляет — оставляем только верхнюю подпись. Если разный
  // («Кол-во | Сумма») — склеиваем: «Остаток · Сумма».
  if (sub && new Set(sub.filter(Boolean)).size > 1) {
    labels = labels.map((t, i) =>
      [t, sub[i]].filter((x, j, a) => x && a.indexOf(x) === j).join(" · ")
    );
  }
  let group = labels.map((_, i) => !!sub?.[i]);

  const title = cleanTitle(
    grid.slice(0, h).map((r) => r.cells.filter((v) => v !== null).join(" "))
  );

  let rows = grid.slice(start).filter((r) => filled(r.cells) > 0);

  // «Итого» 1С ставит последней строкой — показываем её отдельно, внизу.
  let totalRow: RawRow | null = null;
  const totalIdx = rows.findIndex((r) => {
    const first = r.cells.find((v) => v !== null);
    return typeof first === "string" && TOTAL_RE.test(first);
  });
  if (totalIdx >= 0) {
    totalRow = rows[totalIdx];
    rows = rows.filter((_, i) => i !== totalIdx);
  }

  // Оставляем колонку, если у неё есть своя подпись или хоть одно значение.
  // Хвосты объединённых ячеек («Код» растянут на B:D) пусты везде — уходят.
  const keep = labels
    .map((_, c) => c)
    .filter(
      (c) =>
        top[c] !== null ||
        (twoLevel && next[c] !== null) ||
        rows.some((r) => r.cells[c] !== null)
    );
  const pick = (r: RawRow): RawRow => ({
    cells: keep.map((c) => r.cells[c] ?? null),
    dec: keep.map((c) => r.dec[c] ?? null),
  });

  const columns = keep.map((c) => labels[c]);
  group = keep.map((c) => group[c]);
  rows = mergeByItem(columns, group, rows.map(pick));
  const total = totalRow ? pick(totalRow) : null;

  const numeric = columns.map((_, c) => {
    const vals = rows.map((r) => r.cells[c]).filter((v) => v !== null);
    return vals.length > 0 && vals.every((v) => typeof v === "number");
  });

  const find = (re: RegExp, inGroup = false) =>
    columns.findIndex((c, i) => re.test(c) && group[i] === inGroup);
  const roles: Roles = {
    num: find(/^№/),
    code: find(/^код$/i),
    name: find(/номенклатура|наименование/i),
    unit: find(/единица|ед\.?\s*изм/i),
    min: find(/минимальн/i),
    max: find(/максимальн/i),
    rest: find(/^остаток$/i),
    workshops: find(/цех/i),
    whTotal: find(/^итого$/i, true),
  };
  const isStock = roles.min >= 0 && roles.max >= 0 && roles.rest >= 0 && roles.name >= 0;

  return {
    sheet: ws.name,
    title,
    columns,
    numeric,
    group,
    roles,
    isStock,
    rows: rows.map((r) => r.cells),
    dec: rows.map((r) => r.dec),
    total: total?.cells ?? null,
    totalDec: total?.dec ?? null,
  };
}

// ─── Хранение ───

export async function saveReport(
  meta: { fileName: string; fileModifiedAt: Date | null },
  data: ParsedReport
): Promise<{ id: string; uploadedAt: Date; fileModifiedAt: Date | null }> {
  const saved = await prisma.stockReport.create({
    data: {
      fileName: meta.fileName,
      fileModifiedAt: meta.fileModifiedAt,
      data: data as unknown as Prisma.InputJsonValue,
    },
    select: { id: true, uploadedAt: true, fileModifiedAt: true },
  });
  await prisma.stockReport.deleteMany({
    where: { uploadedAt: { lt: new Date(Date.now() - KEEP_DAYS * 24 * 3600_000) } },
  });
  return saved;
}

export async function loadLatestReport(): Promise<Report | null> {
  const row = await prisma.stockReport.findFirst({ orderBy: { uploadedAt: "desc" } });
  if (!row) return null;
  return {
    ...(row.data as unknown as ParsedReport),
    fileName: row.fileName,
    fileModifiedAt: row.fileModifiedAt?.toISOString() ?? null,
    uploadedAt: row.uploadedAt.toISOString(),
  };
}

// ─── Ключ заводского сервера ───

// Сверяем sha256 присланного ключа с тем, что лежит в AppSetting. Сам ключ
// в базе не хранится: утечка дампа не даёт права подменять отчёт.
// Хеша нет (ключ ещё не выдан) — не пускаем никого.
export async function isValidUploadKey(authorization: string | null): Promise<boolean> {
  if (!authorization?.startsWith("Bearer ")) return false;
  const stored = await getSetting(HISOBOT_KEY_HASH);
  if (!stored) return false;
  const got = createHash("sha256").update(authorization.slice(7).trim()).digest();
  const want = Buffer.from(stored, "hex");
  return want.length === got.length && timingSafeEqual(got, want);
}
