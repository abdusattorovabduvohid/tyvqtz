// Объявление от суперадмина всем через бота: «на сайте идут работы»,
// «закончили» и любой свой текст.
//
//   /xabar <текст>  или  /xabar → выбрать готовый / написать свой
//   → бот показывает, как это будет выглядеть, и сколько людей получит
//   → «Yuborish» — ушло всем, «Bekor qilish» — никому.
//
// Без подтверждения не шлём: сообщение у людей назад не заберёшь. Кнопки —
// обычная клавиатура, а не inline: вебхук подписан только на message (см.
// prisma/setup-telegram.mjs).
//
// Кто админ — по привязанному чату, а не по @username: ник можно сменить, и
// его может занять чужой человек.

import { prisma } from "./db";
import { sendToChats, telegramSend, telegramText, type NotifyPayload } from "./notify";

export const SEND = "✅ Yuborish";
export const CANCEL = "❌ Bekor qilish";
/** Готовые тексты: кнопка → что уйдёт людям. */
export const READY: Record<string, string> = {
  "🛠 Yangilanish boshlandi":
    "Saytda yangilanish bo‘lyapti. Sahifalar vaqtincha sekin ochilishi yoki ochilmasligi mumkin. Tugashi bilan xabar beramiz.",
  "🎉 Yangilanish tugadi": "Saytda yangilanish tugadi, ishlashda davom etishingiz mumkin. Eski ko‘rinish chiqsa, sahifani yangilang.",
};
const TITLE = "📢 E’lon";
// Лимит телеграма — 4096 видимых символов; запас на заголовок.
const MAX_TEXT = 3500;
// Забытый черновик не должен поймать случайное слово через неделю.
const DRAFT_TTL_MS = 30 * 60_000;

interface Draft {
  /** Ещё не написан — ждём текст. */
  text: string | null;
  at: number;
}

const keyOf = (chat: string) => `tg_broadcast:${chat}`;
const payloadOf = (text: string): NotifyPayload => ({ title: TITLE, body: text });

function parse(value: string): Draft | null {
  try {
    const d = JSON.parse(value) as Draft;
    return typeof d.at === "number" && Date.now() - d.at < DRAFT_TTL_MS ? d : null;
  } catch {
    return null;
  }
}

async function save(chat: string, text: string | null) {
  const value = JSON.stringify({ text, at: Date.now() } satisfies Draft);
  await prisma.appSetting.upsert({
    where: { key: keyOf(chat) },
    create: { key: keyOf(chat), value },
    update: { value },
  });
}

/** Все, у кого подключён телеграм, кроме самого автора. */
async function audience(exceptId: string) {
  const users = await prisma.user.findMany({
    where: { isActive: true, telegramChatId: { not: null }, NOT: { id: exceptId } },
    select: { id: true, telegramChatId: true },
  });
  return users.map((u) => ({ userId: u.id, chat: u.telegramChatId as string }));
}

/** true — сообщение боту было про объявление, и мы на него ответили. */
export async function handleBroadcast(chat: string, text: string, isPrivate: boolean): Promise<boolean> {
  const cmd = /^\/xabar(?:@\w+)?(?:\s+([\s\S]+))?$/i.exec(text);
  if (!isPrivate) {
    if (cmd) await telegramSend(chat, "Bu buyruq faqat bot bilan shaxsiy yozishmada ishlaydi.");
    return Boolean(cmd);
  }

  const row = await prisma.appSetting.findUnique({ where: { key: keyOf(chat) } });
  if (!cmd && !row) return false;

  const admin = await prisma.user.findFirst({
    where: { telegramChatId: chat, isActive: true, role: { isSuperAdmin: true } },
    select: { id: true },
  });
  const drop = () => prisma.appSetting.deleteMany({ where: { key: keyOf(chat) } });
  if (!admin) {
    await drop(); // права могли забрать, пока черновик ждал
    if (cmd) await telegramSend(chat, "Hammaga xabarni faqat superadmin yubora oladi.");
    return Boolean(cmd);
  }

  const draft = row ? parse(row.value) : null;
  if (!cmd && !draft) {
    await drop();
    if (text !== SEND) return false;
    await telegramSend(chat, "Vaqti o‘tib ketdi, hech kimga yuborilmadi. Qaytadan: /xabar", { keyboard: null });
    return true;
  }
  if (text === CANCEL) {
    await drop();
    await telegramSend(chat, "Bekor qilindi, hech kimga yuborilmadi.", { keyboard: null });
    return true;
  }
  // Другая команда — человек передумал; пусть она и выполнится.
  if (!cmd && text.startsWith("/")) {
    await drop();
    return false;
  }

  if (cmd && !cmd[1]) {
    await save(chat, null);
    await telegramSend(chat, "Hammaga nima deb yozamiz? Matnni yozing yoki tayyorini tanlang.", {
      keyboard: [...Object.keys(READY).map((k) => [k]), [CANCEL]],
    });
    return true;
  }

  if (!cmd && text === SEND) {
    if (!draft?.text) {
      await telegramSend(chat, "Avval xabar matnini yozing.");
      return true;
    }
    // Удаляем ровно тот черновик, что прочитали: двойное нажатие или повтор
    // от телеграма найдёт пустоту и второй раз не разошлёт.
    const mine = await prisma.appSetting.deleteMany({ where: { key: keyOf(chat), value: row!.value } });
    if (mine.count === 0) return true;
    const to = await audience(admin.id);
    const ok = await sendToChats(to, payloadOf(draft.text));
    await telegramSend(
      chat,
      ok === to.length
        ? `Yuborildi: ${ok} kishiga.`
        : `Yuborildi: ${to.length} kishidan ${ok} tasiga. Qolganlariga keyinroq yana urinib ko‘riladi.`,
      { keyboard: null }
    );
    return true;
  }

  // Новый текст: из команды, готовый или исправленный перед отправкой.
  const body = cmd?.[1]?.trim() ?? READY[text] ?? text;
  if (body.length > MAX_TEXT) {
    await telegramSend(chat, `Matn juda uzun: ${body.length} belgi. ${MAX_TEXT} tagacha bo‘lsin.`);
    return true;
  }
  const to = await audience(admin.id);
  if (to.length === 0) {
    await drop();
    await telegramSend(chat, "Telegramini ulagan boshqa xodim yo‘q, yuboradigan odam yo‘q.", { keyboard: null });
    return true;
  }
  await save(chat, body);
  await telegramSend(chat, telegramText(payloadOf(body)));
  await telegramSend(chat, `Shu xabar ${to.length} kishiga boradi. Yuboraymi?\n\nO‘zgartirish uchun yangi matn yozing.`, {
    keyboard: [[SEND], [CANCEL]],
  });
  return true;
}
