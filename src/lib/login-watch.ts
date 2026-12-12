// Сообщение суперадмину о заходе человека, за которым он попросил следить.
//
// Зачем: суперадмин сам ведёт чужие учётки со своих устройств (например,
// директорскую — с рабочего компьютера), и по общему «онлайн» уже не понять,
// заходил ли хозяин учётки сам. Поэтому сообщаем о каждом заходе с
// устройства, которое не отмечено как устройство суперадмина
// (UserDevice.usedByAdminId).
//
// «Заход» — это вход по паролю (api/auth/login) или первое действие после
// перерыва VISIT_GAP_MIN минут (lib/presence.ts): сессия живёт неделю, и
// однажды вошедший человек дальше открывает сайт без пароля.
//
// Как и security-alert, на NOTIFICATIONS_ENABLED не смотрит: это контроль
// доступа, а не рассылка сотрудникам.

import { after } from "next/server";
import { prisma } from "./db";
import { telegramSend } from "./notify";
import type { RequestInfo } from "./request-info";
import { normalizeOs } from "./ua";

// Сколько минут тишины с устройства считаем перерывом: следующее действие
// после него — новый заход. Меньше — посыпались бы сообщения за каждую
// отлучку на обед, больше — пропускали бы короткие заходы.
export const VISIT_GAP_MIN = 30;

export type EntryKind = "login" | "visit";

export interface WatchedUser {
  id: string;
  login: string;
  firstName: string;
  lastName: string;
  watchLoginBy: string | null;
}

type Seen = Pick<RequestInfo, "device" | "os" | "browser" | "ipCity">;

// parse_mode=HTML: имена и модель телефона в разметку превращаться не должны.
function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function tashkentTime(d: Date): string {
  return d.toLocaleString("ru-RU", {
    timeZone: "Asia/Tashkent",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function send(user: WatchedUser, deviceId: string | null, kind: EntryKind, seen?: Seen) {
  if (!user.watchLoginBy) return;
  try {
    const [dev, watcher] = await Promise.all([
      deviceId
        ? prisma.userDevice.findUnique({
            where: { userId_deviceId: { userId: user.id, deviceId } },
            select: { device: true, os: true, browser: true, ipCity: true, usedByAdminId: true },
          })
        : null,
      prisma.user.findUnique({
        where: { id: user.watchLoginBy },
        select: { telegramChatId: true, isActive: true },
      }),
    ]);
    if (!watcher?.isActive || !watcher.telegramChatId) return;
    // Это сам суперадмин под чужой учёткой — о нём сообщать незачем.
    if (dev?.usedByAdminId) return;

    const src: Seen | null = dev ?? seen ?? null;
    const device = src
      ? [src.device, normalizeOs(src.os, src.browser), src.browser].filter(Boolean).join(" · ")
      : "";
    const what = kind === "login" ? "parol bilan kirdi" : "saytni ochdi";

    const text = [
      `<b>👁 ${esc(user.lastName)} ${esc(user.firstName)} ${what}</b>`,
      "",
      `Login: ${esc(user.login)}`,
      `Qurilma: ${esc(device || "noma'lum")}`,
      `Qayerdan: ${esc(src?.ipCity || "noma'lum")}`,
      `Vaqt: ${tashkentTime(new Date())}`,
    ].join("\n");

    await telegramSend(watcher.telegramChatId, text, {
      url: "/dashboard/control",
      buttonText: "Nazorat paneli",
    });
  } catch (err) {
    // Сообщение не должно ронять запрос, ради которого человек пришёл.
    console.error("login watch alert failed", err);
  }
}

// Отправляем уже после ответа: телеграм отвечает до 7 секунд, и человек не
// должен ждать их, открывая страницу. after() держит функцию живой на Vercel.
export function reportWatchedEntry(
  user: WatchedUser,
  deviceId: string | null,
  kind: EntryKind,
  seen?: Seen
): void {
  if (!user.watchLoginBy) return;
  try {
    after(() => send(user, deviceId, kind, seen));
  } catch {
    // Вне запроса after() недоступен — шлём как есть, не дожидаясь.
    void send(user, deviceId, kind, seen);
  }
}
