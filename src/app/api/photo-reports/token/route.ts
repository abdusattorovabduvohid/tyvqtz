import { NextResponse } from "next/server";
import { requirePermission, handleError } from "@/lib/api";
import { issueCaptureToken } from "@/lib/photo-reports";

export const dynamic = "force-dynamic";

// Одноразовое разрешение на съёмку. Страница берёт его в момент открытия
// камеры, и снимок надо отправить, пока оно живо (см. lib/photo-reports.ts).
export async function POST() {
  try {
    const user = await requirePermission("photo-reports", "create");
    return NextResponse.json(await issueCaptureToken(user.id), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleError(err);
  }
}
