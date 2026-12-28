import { NextResponse, after } from "next/server";
import { isValidUploadKey, parseReport, saveReport } from "@/lib/hisobot";
import { alertStockReport } from "@/lib/hisobot-alert";
import { parseMaterial, saveMaterial } from "@/lib/material";

// Приём отчёта склада из 1С.
//
// Файл присылает скрипт на заводском сервере (server/yuborish.ps1) каждое
// утро после того, как 1С его сохранила. Тело запроса — сам .xlsx как есть,
// без multipart: PowerShell 5.1 на Windows Server умеет отправить файл
// только так, а нам так проще читать.
//
// Защита — отдельный ключ (Authorization: Bearer …), его sha256 лежит в
// AppSetting. Не CRON_SECRET: скрипт живёт на чужой машине, и если ключ
// оттуда утечёт, открытым окажется только приём отчёта, а не кроны с
// рассылками. Ключ выдаёт prisma/set-hisobot-key.mjs.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel не пропускает тело больше 4.5 МБ — отвечаем понятной ошибкой
// заранее, чем получать от платформы безликий 413.
const MAX_BYTES = 4 * 1024 * 1024;

function fail(status: number, error: string) {
  return NextResponse.json({ error }, { status });
}

export async function POST(req: Request) {
  if (!(await isValidUploadKey(req.headers.get("authorization")))) {
    return fail(401, "Kalit noto'g'ri");
  }

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) return fail(413, "Fayl 4 MB dan katta");

  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0) return fail(400, "Fayl bo'sh");
  if (buf.length > MAX_BYTES) return fail(413, "Fayl 4 MB dan katta");
  // .xlsx — это zip-архив, он всегда начинается с «PK». Старый .xls или
  // HTML-страница вместо файла сюда не пройдут.
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return fail(400, "Bu .xlsx fayl emas");

  // Имя и время файла скрипт кладёт в заголовки. Имя — в URL-кодировке:
  // заголовки HTTP не переносят кириллицу.
  let fileName = "hisobot.xlsx";
  try {
    const raw = req.headers.get("x-file-name");
    if (raw) fileName = decodeURIComponent(raw).slice(0, 200);
  } catch {
    // битая кодировка — оставляем имя по умолчанию
  }
  // В ту же папку могли сохранить «Материальный отчёт»: у него свои разделы.
  // Без этой проверки он встал бы на место «Проверки запасов».
  try {
    const material = await parseMaterial(buf);
    if (material) {
      await saveMaterial(fileName, material);
      return NextResponse.json({ ok: true, rows: material.count });
    }
  } catch (err) {
    console.error("material upload failed", err);
    return fail(422, `Faylni o'qib bo'lmadi${err instanceof Error ? `: ${err.message}` : ""}`);
  }

  let parsed;
  try {
    parsed = await parseReport(buf);
  } catch (err) {
    console.error("hisobot parse failed", err);
    const msg = err instanceof Error ? err.message : "";
    return fail(422, `Faylni o'qib bo'lmadi${msg ? `: ${msg}` : ""}`);
  }

  const modRaw = req.headers.get("x-file-modified");
  const mod = modRaw ? new Date(modRaw) : null;

  let saved;
  try {
    saved = await saveReport(
      { fileName, fileModifiedAt: mod && !Number.isNaN(mod.getTime()) ? mod : null },
      parsed
    );
  } catch (err) {
    console.error("hisobot save failed", err);
    return fail(500, "Saqlab bo'lmadi");
  }

  // Сводку в телеграм шлём уже после ответа: скрипту на заводе незачем ждать
  // телеграм, а его сбой не должен превращать принятый отчёт в ошибку.
  after(() => alertStockReport(saved, parsed));

  return NextResponse.json({ ok: true, rows: parsed.rows.length });
}
