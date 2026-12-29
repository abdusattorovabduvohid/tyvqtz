// Настройки, которые суперадмин меняет на ходу, без деплоя.

import { prisma } from "./db";
import { isHolidaySeason } from "./new-year";

export const SITE_ENABLED = "site_enabled";
export const LAST_BACKUP_AT = "last_backup_at";
export const NEW_YEAR = "new_year";
// sha256 ключа, с которым заводской сервер присылает отчёт склада из 1С.
// Сам ключ в базе не хранится. Задаётся скриптом prisma/set-hisobot-key.mjs.
export const HISOBOT_KEY_HASH = "hisobot_key_hash";

// Значение читается почти на каждом запросе, поэтому держим его в памяти.
// 5 секунд — компромисс: выключение сайта доходит до всех не мгновенно, но
// без этого кэша каждый чих ходил бы в базу. На Vercel у каждого контейнера
// свой кэш, поэтому «до 5 секунд» — это про худший случай.
const TTL_MS = 5000;
let cache: { value: string | null; at: number } | null = null;
// украшение может подождать дольше: читается при каждом открытии сайта
const NEW_YEAR_TTL_MS = 30_000;
let newYearCache: { value: string | null; at: number } | null = null;

export async function getSetting(key: string): Promise<string | null> {
  const row = await prisma.appSetting.findUnique({ where: { key } });
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string, updatedBy?: string) {
  await prisma.appSetting.upsert({
    where: { key },
    create: { key, value, updatedBy },
    update: { value, updatedBy },
  });
  if (key === SITE_ENABLED) cache = null; // свой контейнер обновляем сразу
  if (key === NEW_YEAR) newYearCache = null;
}

// Включён ли сайт для обычных сотрудников.
//
// По умолчанию — да: если строки в базе нет (первый запуск, чистая база),
// система обязана работать. Ошибка чтения тоже трактуется как «включён» —
// падение базы не должно выглядеть как «сайт выключили».
export async function isSiteEnabled(): Promise<boolean> {
  const now = Date.now();
  if (cache && now - cache.at < TTL_MS) return cache.value !== "off";

  let value: string | null = null;
  try {
    value = await getSetting(SITE_ENABLED);
  } catch {
    return true;
  }
  cache = { value, at: now };
  return value !== "off";
}

export async function setSiteEnabled(enabled: boolean, byUserId: string) {
  await setSetting(SITE_ENABLED, enabled ? "on" : "off", byUserId);
}

// Новогоднее оформление: как решил суперадмин. Пока он переключатель ни разу
// не трогал, решают даты — иначе после обновления сайта оно пропало бы само.
export const isFestive = (value: string | null) => (value ? value === "on" : isHolidaySeason());

/** Украшение не повод задерживать или ронять страницу: база молчит — решают даты. */
export async function isNewYearOn(): Promise<boolean> {
  const now = Date.now();
  if (newYearCache && now - newYearCache.at < NEW_YEAR_TTL_MS) return isFestive(newYearCache.value);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      getSetting(NEW_YEAR),
      new Promise<never>((_, no) => {
        timer = setTimeout(() => no(new Error("timeout")), 1500);
      }),
    ]);
    newYearCache = { value, at: now };
    return isFestive(value);
  } catch {
    return isFestive(newYearCache?.value ?? null);
  } finally {
    clearTimeout(timer);
  }
}

export async function setNewYearOn(on: boolean, byUserId: string) {
  await setSetting(NEW_YEAR, on ? "on" : "off", byUserId);
}
