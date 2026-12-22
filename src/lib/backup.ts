// Резервные копии базы: отметка от GitHub Actions, копия в телеграм и
// напоминание, если копии перестали сниматься.
//
// Дамп снимает воркфлоу .github/workflows/db-backup.yml — каждую ночь, с
// проверкой восстановлением, зашифрованным (AES-256). Пароль есть только в
// секретах GitHub и у суперадмина; сайт его не знает и файл не расшифровывает —
// он лишь записывает отметку и раз в неделю пересылает файл суперадминам в
// телеграм: это бессрочная копия вне GitHub (артефакты живут 90 дней).
//
// Почему напоминание: осенью 2026-го GitHub молча выключил расписание (в
// публичном репозитории — после 60 дней без пушей), и копий не было месяц, а
// отметка в панели не обновлялась с сентября. Никто не заметил. Теперь
// ежедневный крон сам пишет суперадминам, если копии нет больше двух суток.

import { getSetting, setSetting, LAST_BACKUP_AT } from "./settings";
import { sendSuperAdminsDocument, telegramEnabled, tellSuperAdmins } from "./notify";
import { formatDateTimeWeekday } from "./format";

export const LAST_BACKUP_INFO = "last_backup_info";
const BACKUP_TELEGRAM_AT = "backup_telegram_at";
const BACKUP_ALERT_AT = "backup_alert_at";

const DAY_MS = 86_400_000;
// копия снимается каждую ночь: двое суток без неё — уже сбой, а не случайность
export const BACKUP_STALE_MS = 2 * DAY_MS;
// в телеграм — раз в неделю (6 дней: расписание GitHub может съехать на часы)
const TELEGRAM_EVERY_MS = 6 * DAY_MS;
// напоминать о сбое не чаще раза в три дня
const ALERT_EVERY_MS = 3 * DAY_MS;

/** Что проверил воркфлоу: сколько таблиц и строк восстановилось из дампа. */
export interface BackupInfo {
  tables: number;
  rows: number;
  kb: number;
}

export function parseBackupInfo(raw: string | null): BackupInfo | null {
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Partial<BackupInfo>;
    if (typeof j.tables !== "number" || typeof j.rows !== "number") return null;
    return { tables: j.tables, rows: j.rows, kb: typeof j.kb === "number" ? j.kb : 0 };
  } catch {
    return null;
  }
}

const olderThan = (iso: string | null, ms: number) => !iso || !(Date.now() - Date.parse(iso) < ms);

export async function recordBackup(
  info: BackupInfo | null,
  file: { bytes: Uint8Array; name: string } | null
): Promise<{ telegram: number }> {
  const now = new Date();
  await setSetting(LAST_BACKUP_AT, now.toISOString(), "github-actions");
  if (info) await setSetting(LAST_BACKUP_INFO, JSON.stringify(info), "github-actions");

  let telegram = 0;
  if (file && telegramEnabled() && olderThan(await getSetting(BACKUP_TELEGRAM_AT), TELEGRAM_EVERY_MS)) {
    const caption = [
      "<b>🗄 Baza zaxira nusxasi</b>",
      formatDateTimeWeekday(now),
      ...(info ? [`${info.tables} ta jadval · ${info.rows} ta qator · tiklab tekshirilgan`] : []),
      "",
      "Fayl shifrlangan (AES-256). Paroli GitHub’dagi BACKUP_PASSWORD — u siz yozib qo‘ygan joyda ham bor.",
      "Bu xabarni o‘chirmang: bu GitHub’dan tashqaridagi muddatsiz nusxa.",
    ].join("\n");
    telegram = await sendSuperAdminsDocument(file.bytes, file.name, caption);
    if (telegram > 0) await setSetting(BACKUP_TELEGRAM_AT, now.toISOString());
  }
  return { telegram };
}

/** Из ежедневного крона: копии нет дольше двух суток — сказать суперадминам. */
export async function backupStaleAlert(): Promise<boolean> {
  if (!telegramEnabled()) return false;
  const last = await getSetting(LAST_BACKUP_AT);
  if (!olderThan(last, BACKUP_STALE_MS)) return false;
  if (!olderThan(await getSetting(BACKUP_ALERT_AT), ALERT_EVERY_MS)) return false;

  const days = last ? Math.floor((Date.now() - Date.parse(last)) / DAY_MS) : null;
  await tellSuperAdmins(
    [
      days !== null
        ? `<b>⚠️ Baza zaxira nusxasi ${days} kundan beri olinmagan</b>`
        : "<b>⚠️ Baza zaxira nusxasi hali bir marta ham olinmagan</b>",
      "",
      "Zaxira har kecha GitHub Actions’da olinadi. Ehtimoliy sabablar:",
      "• workflow o‘chib qolgan — GitHub → Actions → «Резервная копия базы» → Enable workflow;",
      "• BACKUP_PASSWORD secret’i yo‘q yoki workflow xato bilan tugagan — oxirgi ishga tushishni oching.",
      "",
      "https://github.com/abdusattorovabduvohid/tyvqtz/actions/workflows/db-backup.yml",
    ].join("\n"),
    "/dashboard/control"
  );
  await setSetting(BACKUP_ALERT_AT, new Date().toISOString());
  return true;
}
