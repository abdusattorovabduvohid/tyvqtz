import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission, handleError, ApiError } from "@/lib/api";
import {
  worksSchema,
  worksToDurationSeconds,
  numberWorks,
} from "@/lib/stage-works";

const updateSchema = z.object({
  number: z.number().int().min(1).optional(),
  nameUz: z.string().min(1).optional(),
  nameRu: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  // прислали работы — заменяем их целиком, срок пересчитываем из их дней
  works: worksSchema.optional(),
});

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  try {
    await requirePermission("stages", "update");
    const { works, ...rest } = updateSchema.parse(await req.json());

    if (rest.number !== undefined) {
      const dup = await prisma.stage.findFirst({
        where: { number: rest.number, NOT: { id } },
      });
      if (dup) throw new ApiError(409, `Позиция №${rest.number} уже существует`);
    }

    if (!works) {
      const stage = await prisma.stage.update({
        where: { id },
        data: rest,
        include: { works: { orderBy: { number: "asc" } } },
      });
      return NextResponse.json({ stage });
    }

    // Работы всегда перезаписываем целиком: так проще, чем сверять построчно,
    // и номера остаются подряд, без дыр после удалений. Срок позиции —
    // её последний день (колонка «День»), поэтому пересчитываем его здесь же.
    const rows = numberWorks(works);
    const [, , stage] = await prisma.$transaction([
      prisma.stageWork.deleteMany({ where: { stageId: id } }),
      prisma.stageWork.createMany({
        data: rows.map((w) => ({ ...w, stageId: id })),
      }),
      prisma.stage.update({
        where: { id },
        data: { ...rest, durationSeconds: worksToDurationSeconds(rows) },
        include: { works: { orderBy: { number: "asc" } } },
      }),
    ]);
    return NextResponse.json({ stage });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message ?? "Неверные данные" },
        { status: 400 }
      );
    }
    return handleError(err);
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  try {
    await requirePermission("stages", "delete");
    await prisma.stage.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
