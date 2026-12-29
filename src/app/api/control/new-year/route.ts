import { NextResponse } from "next/server";
import { z } from "zod";
import { handleError, requireSuperAdmin } from "@/lib/api";
import { setNewYearOn } from "@/lib/settings";

const schema = z.object({ enabled: z.boolean() });

// Новогоднее оформление: суперадмин включает и убирает его сам, каждый год.
export async function POST(req: Request) {
  try {
    const admin = await requireSuperAdmin();
    const { enabled } = schema.parse(await req.json());
    await setNewYearOn(enabled, admin.id);
    return NextResponse.json({ ok: true, newYear: enabled });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: "Неверные данные" }, { status: 400 });
    }
    return handleError(err);
  }
}
