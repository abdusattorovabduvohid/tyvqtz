import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { telegramSend } from "@/lib/notify";
import { NOTIFICATIONS_ENABLED } from "@/lib/features";
import { setArchiveChat } from "@/lib/photo-archive";
import { handleBroadcast } from "@/lib/tg-broadcast";

// Вебхук телеграм-бота. Телеграм сам стучится сюда на каждое сообщение.
//
// БЕЗОПАСНОСТЬ: адрес вебхука публичный, поэтому телеграм присылает секрет
// в заголовке X-Telegram-Bot-Api-Secret-Token — сверяем его. Без секрета
// (TELEGRAM_WEBHOOK_SECRET не задан) вебхук просто не работает.
//
// Понимает команды:
//   /start <код> — привязать этот чат к сотруднику (код берётся на сайте)
//   /stop        — отвязать
//   /xabar       — объявление всем, только суперадмин (lib/tg-broadcast.ts)
//   /arxiv       — (в группе, только суперадмин) сделать группу архивом фотоотчётов;
//                  то же делает ссылка t.me/<бот>?startgroup=arxiv: телеграм
//                  добавляет бота в группу и сам шлёт там «/start@<бот> arxiv»

export async function POST(req: Request) {
  // раздел выключен: молча проглатываем апдейты, иначе телеграм копит ошибки
  if (!NOTIFICATIONS_ENABLED) return NextResponse.json({ ok: true });

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ ok: true });
  if (req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    // отвечаем 200, чтобы телеграм не долбил повторами по чужим запросам
    return NextResponse.json({ ok: true });
  }

  try {
    const update = await req.json();
    const msg = update?.message ?? update?.edited_message;
    const chatId = msg?.chat?.id;
    const text: string = (msg?.text ?? "").trim();
    if (!chatId || !text) return NextResponse.json({ ok: true });

    const chat = String(chatId);
    const tgUser = msg?.from?.username ? `@${msg.from.username}` : null;

    // Правка старого сообщения — не новая команда: разослать по ней нельзя.
    if (update?.message && (await handleBroadcast(chat, text, msg.chat.type === "private"))) {
      return NextResponse.json({ ok: true });
    }

    const arxivCmd = text.startsWith("/arxiv") || /^\/start(@\w+)?\s+arxiv$/i.test(text);

    if (text.startsWith("/start") && !arxivCmd) {
      const code = text.split(/\s+/)[1];
      if (!code) {
        await telegramSend(
          chat,
          "Salom! Ulash uchun saytdagi «Bildirishnomalar» sahifasidan «Telegramni ulash» tugmasini bosing."
        );
        return NextResponse.json({ ok: true });
      }

      const user = await prisma.user.findUnique({
        where: { telegramLinkCode: code },
        select: { id: true, firstName: true, lastName: true },
      });
      if (!user) {
        await telegramSend(chat, "Kod eskirgan yoki noto‘g‘ri. Saytdan yangi kod oling.");
        return NextResponse.json({ ok: true });
      }

      // этот же чат мог быть привязан к другому сотруднику — освобождаем
      await prisma.user.updateMany({
        where: { telegramChatId: chat, NOT: { id: user.id } },
        data: { telegramChatId: null, telegramUsername: null },
      });
      await prisma.user.update({
        where: { id: user.id },
        // код одноразовый: сразу гасим
        data: { telegramChatId: chat, telegramUsername: tgUser, telegramLinkCode: null },
      });

      await telegramSend(
        chat,
        `Tayyor, ${user.lastName} ${user.firstName}! Endi TYVQTZ tizimidagi xabarlar shu yerga keladi.\n\nO‘chirish uchun: /stop`
      );
      return NextResponse.json({ ok: true });
    }

    if (text.startsWith("/stop")) {
      await prisma.user.updateMany({
        where: { telegramChatId: chat },
        data: { telegramChatId: null, telegramUsername: null },
      });
      await telegramSend(chat, "Xabarlar o‘chirildi. Qayta ulash — saytdagi «Bildirishnomalar» sahifasida.");
      return NextResponse.json({ ok: true });
    }

    // /arxiv — сделать эту группу архивом фотоотчётов (lib/photo-archive.ts).
    // Только суперадмин и только в группе: личный чат для архива не годится,
    // а чужой человек не должен перенаправить архив к себе.
    if (arxivCmd) {
      const type = msg?.chat?.type;
      if (type !== "group" && type !== "supergroup") {
        await telegramSend(chat, "Bu buyruq arxiv uchun ochilgan yopiq guruhda yuboriladi.");
        return NextResponse.json({ ok: true });
      }
      const fromId = msg?.from?.id ? String(msg.from.id) : null;
      const admin = fromId
        ? await prisma.user.findFirst({
            where: { telegramChatId: fromId, isActive: true, role: { isSuperAdmin: true } },
            select: { id: true },
          })
        : null;
      if (!admin) {
        await telegramSend(chat, "Arxivni faqat saytga Telegram'i ulangan superadmin belgilay oladi.");
        return NextResponse.json({ ok: true });
      }
      await setArchiveChat(chat);
      await telegramSend(
        chat,
        "✅ Bu guruh rasm hisobotlari arxivi qilib belgilandi.\n\nTasdiqlangan va rad etilgan har bir hisobot shu yerga keladi: asl rasm fayli va imzolar zanjiri. Guruhni o‘chirmang va botni chiqarib yubormang."
      );
      return NextResponse.json({ ok: true });
    }

    if (text.startsWith("/help") || text.startsWith("/id")) {
      await telegramSend(
        chat,
        `Chat id: <code>${chat}</code>\n\n/start &lt;kod&gt; — ulash\n/stop — o‘chirish\n/xabar — hammaga xabar (superadmin)`
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("telegram webhook", err);
    // всегда 200: иначе телеграм будет слать этот же апдейт снова и снова
    return NextResponse.json({ ok: true });
  }
}
