import { NextResponse } from "next/server";
import { requireUser, handleError } from "@/lib/api";
import { pendingCounts } from "@/lib/pending";

export const dynamic = "force-dynamic";

// Цифры «ждёт вас» для меню: опрашиваются раз в минуту, пока вкладка видна.
export async function GET() {
  try {
    const user = await requireUser();
    return NextResponse.json(await pendingCounts(user));
  } catch (err) {
    return handleError(err);
  }
}
