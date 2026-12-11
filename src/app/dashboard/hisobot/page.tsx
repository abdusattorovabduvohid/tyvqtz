import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { loadLatestReport } from "@/lib/hisobot";
import { prisma } from "@/lib/db";
import { telegramEnabled } from "@/lib/notify";
import { tashkentDayStart } from "@/lib/security-alert";
import { HisobotClient } from "./HisobotClient";

// Отчёт склада из 1С. Виден тем, чьей роли дали «Ombor hisoboti → view»
// (суперадмину — всегда).
export const dynamic = "force-dynamic";

export default async function HisobotPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "hisobot", "view")) redirect("/dashboard");

  const [report, me] = await Promise.all([
    loadLatestReport(),
    prisma.user.findUnique({ where: { id: user.id }, select: { telegramChatId: true } }),
  ]);
  // Кнопка «получать в телеграм» — только если бот вообще настроен.
  const telegram = telegramEnabled() ? { linked: Boolean(me?.telegramChatId) } : null;

  // Свежесть — по тому, когда 1С сохранила файл, а не когда он дошёл до
  // сайта: вчерашний отчёт, присланный сегодня, свежим не стал. «Сегодня»
  // считаем по Ташкенту: сервер живёт по UTC, и до 05:00 у него ещё вчера.
  const asOf = report ? new Date(report.fileModifiedAt ?? report.uploadedAt) : null;
  const isToday = asOf ? asOf >= tashkentDayStart(new Date()) : false;

  return <HisobotClient report={report} isToday={isToday} telegram={telegram} />;
}
