// Кто сейчас в системе.
//
// В вебе нет постоянного соединения, как в телеграме: браузер забирает
// страницу и отсоединяется. Поэтому «онлайн» здесь — это «был активен в
// последние ONLINE_MIN минут», и человек, закрывший вкладку, ещё пару минут
// числится онлайн. Иначе пришлось бы держать WebSocket, а на Vercel это
// отдельный сервис и отдельные деньги ради двух минут точности.
//
// Отметка ставится и человеку (User.lastSeenAt), и его устройству
// (UserDevice.lastSeenAt). Второе нужно, когда под одной учёткой сидят с
// разных устройств — например, суперадмин ведёт учётку директора со своего
// компьютера: по одной отметке на человека не понять, заходил ли директор
// со своего телефона сам.

import { headers } from "next/headers";
import { prisma } from "./db";
import { requestInfoFrom } from "./request-info";
import { reportWatchedEntry, VISIT_GAP_MIN, type WatchedUser } from "./login-watch";

export const ONLINE_MIN = 2; // «онлайн»
export const IDLE_MIN = 15; // «недавно был»

// Как часто разрешаем писать в базу. Без этого порога каждый запрос
// сотрудника превращался бы в UPDATE, а соединений у Supabase немного.
const WRITE_EVERY_MS = 60_000;

// Последняя запись по каждой паре «человек + устройство» в этом контейнере.
const lastWrite = new Map<string, number>();

export async function touch(user: WatchedUser, deviceId: string | null): Promise<void> {
  const now = Date.now();
  const key = `${user.id}:${deviceId ?? ""}`;
  const prev = lastWrite.get(key) ?? 0;
  if (now - prev < WRITE_EVERY_MS) return;
  lastWrite.set(key, now);

  // Отметка присутствия не должна ронять запрос, ради которого человек
  // пришёл: упало — забыли и пошли дальше.
  try {
    const at = new Date(now);
    await prisma.user.update({
      where: { id: user.id },
      data: { lastSeenAt: at },
    });
    if (deviceId) await touchDevice(user, deviceId, at);
  } catch {
    lastWrite.delete(key);
  }
}

async function touchDevice(user: WatchedUser, deviceId: string, at: Date) {
  const info = requestInfoFrom(await headers());
  const data = {
    lastSeenAt: at,
    ...(info.ip ? { ip: info.ip } : {}),
    ...(info.ipCity ? { ipCity: info.ipCity } : {}),
  };

  // Устройство молчало дольше перерыва — это новый заход. Узнаём об этом
  // условием в самом UPDATE, а не чтением перед записью: два параллельных
  // запроса не должны прислать два одинаковых сообщения.
  const gapFrom = new Date(at.getTime() - VISIT_GAP_MIN * 60_000);
  const returned = await prisma.userDevice.updateMany({
    where: { userId: user.id, deviceId, lastSeenAt: { lt: gapFrom } },
    data,
  });
  if (returned.count > 0) {
    reportWatchedEntry(user, deviceId, "visit");
    return;
  }
  await prisma.userDevice.updateMany({
    where: { userId: user.id, deviceId },
    data,
  });
}

export type PresenceState = "online" | "idle" | "offline";

export function presenceOf(lastSeenAt: Date | null): PresenceState {
  if (!lastSeenAt) return "offline";
  const min = (Date.now() - lastSeenAt.getTime()) / 60_000;
  if (min <= ONLINE_MIN) return "online";
  if (min <= IDLE_MIN) return "idle";
  return "offline";
}
