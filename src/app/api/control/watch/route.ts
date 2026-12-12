import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { handleError, requireSuperAdmin } from "@/lib/api";

const schema = z.object({
  userId: z.string().min(1),
  on: z.boolean(),
});

// «Сообщать о заходе»: суперадмин просит присылать ему в телеграм каждый
// заход этого человека. Сами сообщения шлёт lib/login-watch.ts.
//
// Сообщения получает тот, кто включил: если следить взялся другой
// суперадмин, включение просто переводит их на себя.
export async function POST(req: Request) {
  try {
    const admin = await requireSuperAdmin();
    const { userId, on } = schema.parse(await req.json());

    // updateMany, а не update: двойное нажатие или уже удалённый человек
    // не должны вылетать ошибкой
    await prisma.user.updateMany({
      where: { id: userId },
      data: { watchLoginBy: on ? admin.id : null },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Неверные данные" }, { status: 400 });
    }
    return handleError(err);
  }
}
