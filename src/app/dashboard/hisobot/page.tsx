import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { loadLatestReport } from "@/lib/hisobot";
import { loadMaterial } from "@/lib/material";
import { prisma } from "@/lib/db";
import { telegramEnabled } from "@/lib/notify";
import { stockRecipients } from "@/lib/hisobot-alert";
import { tashkentDayStart } from "@/lib/security-alert";
import { HisobotClient } from "./HisobotClient";

// Отчёт склада из 1С. Виден тем, чьей роли дали «Ombor hisoboti → view»
// (суперадмину — всегда).
export const dynamic = "force-dynamic";

export default async function HisobotPage({ searchParams }: {
  searchParams: Promise<{ ombor?: string | string[]; bolim?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "hisobot", "view")) redirect("/dashboard");

  const tg = telegramEnabled();
  // Отправить сводку вручную может только суперадмин — ему же покажем,
  // скольким людям она уйдёт.
  const canSend = tg && user.role.isSuperAdmin;
  const [report, material, me, recipients] = await Promise.all([
    loadLatestReport(),
    loadMaterial(),
    prisma.user.findUnique({ where: { id: user.id }, select: { telegramChatId: true } }),
    canSend ? stockRecipients() : null,
  ]);
  // Кнопки телеграма — только если бот вообще настроен.
  const telegram = tg
    ? { linked: Boolean(me?.telegramChatId), sendTo: recipients ? recipients.length : null }
    : null;

  // Свежесть — по тому, когда 1С сохранила файл, а не когда он дошёл до
  // сайта: вчерашний отчёт, присланный сегодня, свежим не стал. «Сегодня»
  // считаем по Ташкенту: сервер живёт по UTC, и до 05:00 у него ещё вчера.
  const asOf = report ? new Date(report.fileModifiedAt ?? report.uploadedAt) : null;
  const isToday = asOf ? asOf >= tashkentDayStart(new Date()) : false;

  // Выбранный склад (?ombor=38) — чтобы ссылка открывала сразу его.
  // Неизвестное имя страница просто проигнорирует.
  const { ombor, bolim } = await searchParams;
  const initialPlace = typeof ombor === "string" ? ombor : null;

  // Раздел: из адреса; ссылка на склад (?ombor=…) ведёт в контроль запасов;
  // иначе — все товары, если такой отчёт уже загружен.
  const { all, idle } = material;
  const section =
    bolim === "yotgan" && idle.length ? "yotgan"
    : bolim === "nazorat" || initialPlace || !all ? "nazorat"
    : "hammasi";

  return (
    <HisobotClient
      report={report}
      isToday={isToday}
      telegram={telegram}
      initialPlace={initialPlace}
      all={all}
      idle={idle}
      initialSection={section}
      canUpload={user.role.isSuperAdmin}
    />
  );
}
