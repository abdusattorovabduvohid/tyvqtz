import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser, requirePermission, handleError, ApiError } from "@/lib/api";
import { canOpenPhotoReports } from "@/lib/permissions";
import { getRequestInfo } from "@/lib/request-info";
import { deleteObjects, uploadObject } from "@/lib/storage";
import { listPhotoReports, verifyCaptureToken, waitCount } from "@/lib/photo-reports";
import {
  PHOTO_MAX_BYTES,
  THUMB_MAX_BYTES,
  isValidWagonNumber,
  normalizeWagonNumber,
  type PhotoListResponse,
  type PhotoScope,
} from "@/lib/photo-common";

export const dynamic = "force-dynamic";

const SCOPES: PhotoScope[] = ["mine", "wait", "all"];

// Список отчётов одной вкладки + сколько ждёт подписи этого человека.
export async function GET(req: Request) {
  try {
    const user = await requireUser();
    if (!canOpenPhotoReports(user.role)) throw new ApiError(403, "Недостаточно прав");
    const params = new URL(req.url).searchParams;
    const scope = params.get("scope") as PhotoScope;
    if (!SCOPES.includes(scope)) throw new ApiError(400, "Неизвестная вкладка");
    const [reports, wait] = await Promise.all([
      listPhotoReports(user, scope, params.get("q") ?? ""),
      waitCount(user),
    ]);
    const body: PhotoListResponse = { reports, waitCount: wait };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return handleError(err);
  }
}

// JPEG начинается с FF D8 FF. Проверяем сами, а не верим типу из формы:
// его подставляет клиент.
function isJpeg(b: Uint8Array): boolean {
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

async function readJpeg(form: FormData, field: string, max: number): Promise<Uint8Array> {
  const file = form.get(field);
  if (!(file instanceof Blob) || file.size === 0) throw new ApiError(400, "Rasm yuborilmadi");
  if (file.size > max) throw new ApiError(413, "Rasm juda katta");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isJpeg(bytes)) throw new ApiError(400, "Rasm formati noto‘g‘ri");
  return bytes;
}

// Новый отчёт: снимок с камеры страницы + номер вагона.
//
// Порядок: разрешение на съёмку → файлы в хранилище → запись в базе. Если
// запись не легла (например, то же разрешение прислали дважды), файлы
// убираем, чтобы в хранилище не копился мусор.
export async function POST(req: Request) {
  try {
    const user = await requirePermission("photo-reports", "create");
    const form = await req.formData().catch(() => {
      throw new ApiError(400, "Неверные данные");
    });

    const captureId = await verifyCaptureToken(String(form.get("token") ?? ""), user.id);
    const wagonNumber = normalizeWagonNumber(String(form.get("wagonNumber") ?? ""));
    if (!isValidWagonNumber(wagonNumber)) throw new ApiError(400, "Vagon nomeri noto‘g‘ri");

    const used = await prisma.photoReport.findUnique({ where: { captureId }, select: { id: true } });
    if (used) throw new ApiError(409, "Bu rasm allaqachon yuborilgan");

    const photo = await readJpeg(form, "photo", PHOTO_MAX_BYTES);
    const thumb = await readJpeg(form, "thumb", THUMB_MAX_BYTES);

    // папка по месяцу — чтобы в панели Supabase было удобно смотреть
    const now = new Date();
    const dir = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    const photoPath = `${dir}/${captureId}.jpg`;
    const thumbPath = `${dir}/${captureId}_t.jpg`;

    await uploadObject(photoPath, photo, "image/jpeg");
    try {
      await uploadObject(thumbPath, thumb, "image/jpeg");
      const info = getRequestInfo(req);
      const report = await prisma.photoReport.create({
        data: {
          wagonNumber,
          userId: user.id,
          photoPath,
          thumbPath,
          bytes: photo.length + thumb.length,
          // отпечаток — для акта и архива: по нему видно, что снимок не подменяли
          sha256: createHash("sha256").update(photo).digest("hex"),
          captureId,
          ip: info.ip,
          device: [info.device, info.os, info.browser].filter(Boolean).join(" · ") || null,
          userAgent: info.userAgent,
        },
        select: { id: true },
      });
      return NextResponse.json({ id: report.id });
    } catch (err) {
      await deleteObjects([photoPath, thumbPath]).catch(() => {});
      // гонка двух одинаковых отправок: вторая упирается в unique captureId
      if ((err as { code?: string })?.code === "P2002") {
        throw new ApiError(409, "Bu rasm allaqachon yuborilgan");
      }
      throw err;
    }
  } catch (err) {
    return handleError(err);
  }
}
