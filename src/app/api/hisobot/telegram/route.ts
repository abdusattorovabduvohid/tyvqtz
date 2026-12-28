import { NextResponse } from "next/server";
import { ApiError, handleError, requireSuperAdmin } from "@/lib/api";
import { telegramEnabled } from "@/lib/notify";
import { sendLatestStockSummary, sendMaterial } from "@/lib/hisobot-alert";

// Сводка склада в телеграм по кнопке — когда захочет суперадмин (в 13:00,
// в 16:00…). Сама по себе сводка уходит, когда из 1С приходит отчёт; это
// дополнительная отправка последнего отчёта, а не замена.
//
// Только суперадмин: сообщение уходит всем получателям, включая директора,
// и раздавать такую кнопку через права роли пока незачем.

export const dynamic = "force-dynamic";
// Длинная сводка — до 10 сообщений с паузой ~1 с между ними.
export const maxDuration = 60;

// what: check — мин/макс (по умолчанию), all — все товары, idle — неликвид и
// малоликвид, news — только что загрузили файлы (kinds: какие).
export async function POST(req: Request) {
  try {
    await requireSuperAdmin();
    if (!telegramEnabled()) throw new ApiError(400, "Telegram bot sozlanmagan");

    const body = (await req.json().catch(() => ({}))) as { what?: unknown; kinds?: unknown };
    const kinds = Array.isArray(body.kinds) ? body.kinds : [];
    const res =
      body.what === "all" || body.what === "idle" ? await sendMaterial(body.what)
      : body.what === "news" ? await sendMaterial({ full: kinds.includes("full"), period: kinds.includes("period") })
      : await sendLatestStockSummary();
    if (!res) throw new ApiError(404, "Ombor hisoboti hali kelmagan");
    if (res.recipients === 0) throw new ApiError(400, "Telegramni hech kim ulamagan");

    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return handleError(err);
  }
}
