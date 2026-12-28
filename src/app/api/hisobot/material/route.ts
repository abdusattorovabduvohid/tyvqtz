import { NextResponse } from "next/server";
import { ApiError, handleError, requireSuperAdmin } from "@/lib/api";
import { parseMaterial, saveMaterial } from "@/lib/material";

// Загрузка «Материального отчёта» 1С кнопкой со страницы склада.
// Тело — сам .xlsx, имя — в заголовке x-file-name (URL-кодировка), как и у
// заводского скрипта (см. ../upload). Только суперадмин: файл сразу меняет
// то, что видят все.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel не пропускает тело больше 4.5 МБ.
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    await requireSuperAdmin();
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) throw new ApiError(413, "Fayl 4 MB dan katta");
    const buf = Buffer.from(await req.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new ApiError(413, "Fayl 4 MB dan katta");
    // .xlsx — zip-архив, начинается с «PK»
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new ApiError(400, "Bu .xlsx fayl emas");

    let parsed;
    try {
      parsed = await parseMaterial(buf);
    } catch (err) {
      console.error("material parse failed", err);
      throw new ApiError(422, `Faylni o'qib bo'lmadi: ${err instanceof Error ? err.message : ""}`);
    }
    if (!parsed) throw new ApiError(422, "Bu «Материальный отчет» fayli emas");

    let fileName = "material.xlsx";
    try {
      fileName = decodeURIComponent(req.headers.get("x-file-name") ?? fileName).slice(0, 200);
    } catch {
      // битая кодировка — оставляем имя по умолчанию
    }
    const fresh = await saveMaterial(fileName, parsed);
    // Телеграм — отдельным запросом, когда загружены все выбранные файлы
    // (MaterialUpload): иначе три файла — три сообщения, а по одному
    // трёхмесячному отчёту неликвид ушёл бы как малоликвид.
    return NextResponse.json({ ok: true, kind: parsed.kind, count: parsed.count, fresh });
  } catch (err) {
    return handleError(err);
  }
}
