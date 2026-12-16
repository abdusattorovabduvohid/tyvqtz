// Телеграм-архив фотоотчётов.
//
// Отчёт — доказательство для проверок, и хранить его надо бессрочно. Свой
// диск у Vercel отсутствует, бесплатный Supabase Storage — 1 ГБ, а телеграм
// хранит файлы бесплатно и без срока. Поэтому каждый закрытый отчёт
// (подписан СТТК или отклонён) бот отправляет в закрытую группу архива:
// снимок ФАЙЛОМ — байт в байт тот, что загрузили, SHA-256 сходится, — а в
// подписи вся цепочка: кто снял, кто и когда подписал, причина отказа.
//
// Группу назначает суперадмин: добавляет бота в группу и пишет там /arxiv
// (api/telegram/webhook). Её id лежит в AppSetting «photo_archive_chat».
//
// Отправка — сразу после последней подписи; не получилось (телеграм не
// ответил, интернет моргнул) — повторяет крон (/api/cron/retry и
// /api/cron/notify). Отчёты, закрытые до подключения архива, крон отправит
// сам, по несколько штук за проход.

import { prisma } from "./db";
import { getSetting, setSetting } from "./settings";
import { telegramEnabled, telegramSend } from "./notify";
import { downloadObject } from "./storage";
import { formatDateTimeWeekday } from "./format";

export const PHOTO_ARCHIVE_CHAT = "photo_archive_chat";
const MAX_TRIES = 20;
// повтор не раньше чем через 3 минуты: заодно это замок — пока одна
// отправка идёт, вторая (крон или соседний запрос) отчёт не возьмёт
const RETRY_AFTER_MS = 3 * 60_000;
const CLOSED = ["done", "rejected"];

export async function archiveChat(): Promise<string | null> {
  if (!telegramEnabled()) return null;
  try {
    return (await getSetting(PHOTO_ARCHIVE_CHAT))?.trim() || null;
  } catch {
    return null;
  }
}

// Ссылка на сообщение есть только у супергрупп и каналов (id вида -100…).
// Обычная группа становится супергруппой сама, например когда в ней
// включают видимость истории для новых участников.
export function archiveLink(chat: string | null, msgId: number | null): string | null {
  if (!chat || !msgId || !chat.startsWith("-100")) return null;
  return `https://t.me/c/${chat.slice(4)}/${msgId}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const PERSON = {
  select: {
    firstName: true,
    lastName: true,
    middleName: true,
    seh: true,
    role: { select: { nameUz: true } },
  },
} as const;

type Person = { firstName: string; lastName: string; middleName: string | null; seh: string | null; role: { nameUz: string } };

const fullName = (u: Person) => [u.lastName, u.firstName, u.middleName].filter(Boolean).join(" ");
const who = (u: Person) => `${fullName(u)} (${u.role.nameUz}${u.seh ? `, ${u.seh}-sex` : ""})`;

async function loadForArchive(id: string) {
  return prisma.photoReport.findUnique({
    where: { id },
    include: { user: PERSON, signs: { orderBy: { signedAt: "asc" }, include: { user: PERSON } } },
  });
}
type ArchiveRow = NonNullable<Awaited<ReturnType<typeof loadForArchive>>>;

function caption(r: ArchiveRow, reasonMax = 300): string {
  const lines = [
    `<b>Vagon № ${esc(r.wagonNumber)}</b> — ${r.status === "done" ? "✅ Tasdiqlandi" : "❌ Rad etildi"}`,
    "",
    `📷 Rasm: ${esc(who(r.user))}`,
    `     ${formatDateTimeWeekday(r.createdAt)}`,
  ];
  for (const s of r.signs) {
    lines.push(
      `${s.decision === "accepted" ? "✅" : "❌"} ${s.step === "master" ? "Master" : "СТТК"}: ${esc(who(s.user))}`,
      `     ${formatDateTimeWeekday(s.signedAt)}`
    );
    if (s.comment) lines.push(`     Sabab: ${esc(s.comment.slice(0, reasonMax))}`);
  }
  lines.push("", `SHA-256: <code>${r.sha256 ?? "—"}</code>`, `ID: <code>${r.id}</code>`);
  return lines.join("\n");
}

type SendResult = { ok: true; messageId: number } | { ok: false; migrateTo?: string; error: string };

async function sendDocument(chat: string, bytes: Uint8Array, filename: string, text: string): Promise<SendResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, error: "no token" };
  const fd = new FormData();
  fd.set("chat_id", chat);
  fd.set("caption", text);
  fd.set("parse_mode", "HTML");
  // документом, а не фото: фото телеграм пережимает, и отпечаток бы не сошёлся
  fd.set("document", new Blob([bytes as BlobPart], { type: "image/jpeg" }), filename);
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendDocument`, {
      method: "POST",
      body: fd,
      signal: AbortSignal.timeout(20_000),
    });
    const j = (await r.json().catch(() => null)) as {
      ok?: boolean;
      result?: { message_id: number };
      description?: string;
      parameters?: { migrate_to_chat_id?: number };
    } | null;
    if (j?.ok && j.result) return { ok: true, messageId: j.result.message_id };
    return {
      ok: false,
      migrateTo: j?.parameters?.migrate_to_chat_id ? String(j.parameters.migrate_to_chat_id) : undefined,
      error: `${r.status} ${j?.description ?? ""}`.trim(),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Отправить один закрытый отчёт в архив. true — отправлен этим вызовом. */
export async function archiveReport(id: string): Promise<boolean> {
  const chat = await archiveChat();
  if (!chat) return false;

  const now = new Date();
  // забираем отчёт себе: условное обновление не даст двум процессам
  // отправить его дважды
  const claimed = await prisma.photoReport.updateMany({
    where: {
      id,
      archivedAt: null,
      status: { in: CLOSED },
      photoPath: { not: null },
      archiveTries: { lt: MAX_TRIES },
      OR: [{ archiveTryAt: null }, { archiveTryAt: { lt: new Date(now.getTime() - RETRY_AFTER_MS) } }],
    },
    data: { archiveTryAt: now },
  });
  if (claimed.count === 0) return false;

  try {
    const r = await loadForArchive(id);
    if (!r?.photoPath) return false;
    const bytes = await downloadObject(r.photoPath);
    const day = formatDateTimeWeekday(r.createdAt).split(" · ")[0].split(".").reverse().join("-");
    const filename = `${r.wagonNumber}_${day}_${r.id}.jpg`;

    let text = caption(r);
    if (text.length > 1000) text = caption(r, 80); // у телеграма потолок подписи — 1024 символа

    let target = chat;
    let res = await sendDocument(target, bytes, filename, text);
    // обычную группу повысили до супергруппы — у неё новый id
    if (!res.ok && res.migrateTo) {
      target = res.migrateTo;
      await setSetting(PHOTO_ARCHIVE_CHAT, target);
      res = await sendDocument(target, bytes, filename, text);
    }
    if (!res.ok) throw new Error(res.error);

    await prisma.photoReport.update({
      where: { id },
      data: { archivedAt: new Date(), archiveChat: target, archiveMsgId: res.messageId },
    });
    return true;
  } catch (err) {
    console.error("photo archive", id, err);
    await prisma.photoReport
      .update({ where: { id }, data: { archiveTries: { increment: 1 } } })
      .catch(() => {});
    return false;
  }
}

/** Добить неотправленные. Немного за раз: у телеграма лимит ~20 сообщений в минуту на группу. */
export async function archivePending(limit = 5): Promise<number> {
  if (!(await archiveChat())) return 0;
  const rows = await prisma.photoReport.findMany({
    where: {
      archivedAt: null,
      status: { in: CLOSED },
      photoPath: { not: null },
      archiveTries: { lt: MAX_TRIES },
      OR: [{ archiveTryAt: null }, { archiveTryAt: { lt: new Date(Date.now() - RETRY_AFTER_MS) } }],
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
    take: limit,
  });
  let sent = 0;
  for (const r of rows) if (await archiveReport(r.id)) sent++;
  return sent;
}

/** Назначить группу архива (команда /arxiv). Сбрасываем счётчики неудач — пусть крон пробует заново. */
export async function setArchiveChat(chat: string) {
  await setSetting(PHOTO_ARCHIVE_CHAT, chat);
  await prisma.photoReport.updateMany({
    where: { archivedAt: null },
    data: { archiveTries: 0, archiveTryAt: null },
  });
}

/** Сообщение всем суперадминам с подключённым телеграмом. */
export async function tellSuperAdmins(text: string, url?: string) {
  const admins = await prisma.user.findMany({
    where: { isActive: true, telegramChatId: { not: null }, role: { isSuperAdmin: true } },
    select: { telegramChatId: true },
  });
  await Promise.allSettled(
    admins.map((a) => telegramSend(a.telegramChatId as string, text, url ? { url, buttonText: "Ochish" } : {}))
  );
}
