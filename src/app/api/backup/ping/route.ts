import { NextResponse } from "next/server";
import { recordBackup, type BackupInfo } from "@/lib/backup";

// Отметка «резервная копия снята».
//
// Дёргает GitHub Actions последним шагом воркфлоу (.github/workflows/db-backup.yml),
// после удачного дампа и проверки восстановлением. Может прийти:
//   · пустым POST — просто отметка (как раньше);
//   · multipart: tables, rows, kb — что восстановилось при проверке, и
//     file — зашифрованный дамп; его раз в неделю пересылаем суперадминам в
//     телеграм (lib/backup.ts). Расшифровать его сайт не может и не должен.
//
// Защита та же, что у крона: Authorization: Bearer <CRON_SECRET>.

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// у Vercel потолок тела запроса 4,5 МБ; больше воркфлоу файл и не шлёт
const MAX_FILE = 4_400_000;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  // Без секрета в окружении эндпоинт закрыт: открытый доступ позволил бы
  // кому угодно рисовать «бэкап свежий», когда его на самом деле нет.
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

function count(v: FormDataEntryValue | null): number | null {
  const n = Number(v);
  return v !== null && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Не авторизован" }, { status: 401 });
  }
  try {
    let info: BackupInfo | null = null;
    let file: { bytes: Uint8Array; name: string } | null = null;

    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const fd = await req.formData();
      const tables = count(fd.get("tables"));
      const rows = count(fd.get("rows"));
      if (tables !== null && rows !== null) info = { tables, rows, kb: count(fd.get("kb")) ?? 0 };

      const f = fd.get("file");
      if (f instanceof File && f.size > 0 && f.size <= MAX_FILE) {
        const name = f.name.replace(/[^\w.-]/g, "_").slice(0, 80) || "tyvqtz-backup.sql.gz.enc";
        file = { bytes: new Uint8Array(await f.arrayBuffer()), name };
      }
    }

    const { telegram } = await recordBackup(info, file);
    return NextResponse.json({ ok: true, telegram });
  } catch (err) {
    console.error("backup ping failed", err);
    return NextResponse.json({ error: "Внутренняя ошибка сервера" }, { status: 500 });
  }
}
