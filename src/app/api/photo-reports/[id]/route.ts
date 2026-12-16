import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireUser, requireSuperAdmin, handleError, ApiError } from "@/lib/api";
import { can } from "@/lib/permissions";
import { getRequestInfo } from "@/lib/request-info";
import { deleteObjects } from "@/lib/storage";
import { NEXT_STATUS, STEP_SECTION } from "@/lib/photo-reports";
import { archiveReport } from "@/lib/photo-archive";
import { PHOTO_STEPS } from "@/lib/photo-common";

type Params = { params: Promise<{ id: string }> };

// step — какой шаг человек видел на экране. Если его уже подписал кто-то
// другой (два мастера нажали одновременно), второй получит отказ, а не
// молча подпишет следующий шаг за СТТК.
const signSchema = z.object({
  step: z.enum(PHOTO_STEPS),
  decision: z.enum(["accepted", "rejected"]),
  comment: z.string().max(500).optional().nullable(),
});

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  try {
    const user = await requireUser();
    const { step, decision, comment } = signSchema.parse(await req.json());

    if (!can(user.role, STEP_SECTION[step], "update")) {
      throw new ApiError(403, "Bu bosqichni imzolashga ruxsatingiz yo‘q");
    }

    const report = await prisma.photoReport.findUnique({
      where: { id },
      select: { userId: true, status: true, signs: { select: { userId: true } } },
    });
    if (!report) throw new ApiError(404, "Hisobot topilmadi");
    if (report.status !== step) {
      throw new ApiError(409, "Bu bosqich allaqachon imzolangan yoki hali navbati kelmagan");
    }
    // свой снимок не подписывают; мастер не ставит вторую подпись за СТТК
    if (report.userId === user.id) throw new ApiError(403, "O‘zingiz olgan rasmni imzolay olmaysiz");
    if (report.signs.some((s) => s.userId === user.id)) {
      throw new ApiError(403, "Bitta odam ikki bosqichni imzolay olmaydi");
    }

    const text = (comment ?? "").trim();
    if (decision === "rejected" && text.length < 3) {
      throw new ApiError(400, "Rad etish sababini yozing (kamida 3 harf)");
    }

    const info = getRequestInfo(req);
    await prisma.$transaction(async (tx) => {
      // переход статуса — условный: проиграл гонку → 0 строк → отказ
      const moved = await tx.photoReport.updateMany({
        where: { id, status: step },
        data: { status: decision === "rejected" ? "rejected" : NEXT_STATUS[step] },
      });
      if (moved.count === 0) throw new ApiError(409, "Bu bosqichni boshqa odam allaqachon imzoladi");
      await tx.photoReportSign.create({
        data: {
          reportId: id,
          step,
          userId: user.id,
          decision,
          comment: decision === "rejected" ? text : null,
          ip: info.ip,
          device: [info.device, info.os, info.browser].filter(Boolean).join(" · ") || null,
        },
      });
    });

    // отчёт закрыт — сразу в телеграм-архив. Не вышло — повторит крон, а
    // подпись уже сохранена, поэтому ошибка архива человеку не показывается.
    if (decision === "rejected" || step === "otk") {
      await archiveReport(id).catch((err) => console.error("photo archive", id, err));
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Неверные данные" }, { status: 400 });
    }
    return handleError(err);
  }
}

// Удаление отчёта целиком: запись, подписи и файлы. Отчёт — доказательство,
// поэтому только суперадмин. Копия в телеграм-архиве, если была, остаётся.
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  try {
    await requireSuperAdmin();
    const report = await prisma.photoReport.findUnique({
      where: { id },
      select: { photoPath: true, thumbPath: true },
    });
    if (!report) throw new ApiError(404, "Hisobot topilmadi");
    await deleteObjects([report.photoPath, report.thumbPath].filter((p): p is string => Boolean(p)));
    await prisma.photoReport.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
