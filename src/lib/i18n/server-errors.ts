import type { Lang } from "./translations";

// Перевод текстов ошибок, которые присылает сервер.
//
// Сервер пишет ошибки одной строкой — исторически по-русски, новые разделы
// (фотоотчёты) по-узбекски. Узбекоязычный сотрудник видел посреди своего
// интерфейса «Вы не назначены на этот этап». Переводим на клиенте по точному
// тексту: так не нужно протаскивать коды ошибок через пятьдесят мест в API,
// а незнакомый текст просто показывается как есть.
//
// Добавили новую ApiError — допишите её сюда парой [рус, узб].
const PAIRS: [ru: string, uz: string][] = [
  ["Это не «Материальный отчет»", "Bu «Материальный отчет» fayli emas"],
  ["Это не файл .xlsx", "Bu .xlsx fayl emas"],
  ["Файл больше 4 МБ", "Fayl 4 MB dan katta"],
  ["Недостаточно прав", "Ruxsatingiz yetarli emas"],
  ["Не авторизован", "Sessiya tugadi, tizimga qayta kiring"],
  ["Неверный логин или пароль", "Login yoki parol noto‘g‘ri"],
  ["Введите логин", "Loginni kiriting"],
  ["Введите пароль", "Parolni kiriting"],
  ["Внутренняя ошибка сервера", "Serverda xatolik. Birozdan keyin qayta urinib ko‘ring"],
  ["Неверные данные", "Ma’lumot noto‘g‘ri to‘ldirilgan"],
  ["Неверные данные подписки", "Bildirishnoma obunasi noto‘g‘ri"],
  ["Неизвестное действие", "Noma’lum amal"],
  ["Неизвестная вкладка", "Noma’lum bo‘lim"],
  ["Неизвестная секция в правах", "Ruxsatlarda noma’lum bo‘lim"],
  ["Раздел отключён", "Bu bo‘lim o‘chirilgan"],
  // пользователи и роли
  ["Пользователь не найден", "Foydalanuvchi topilmadi"],
  ["Некоторые пользователи не найдены", "Ba’zi foydalanuvchilar topilmadi"],
  ["Логин уже занят", "Bu login band"],
  ["Логин минимум 3 символа", "Login kamida 3 ta belgi bo‘lsin"],
  ["Пароль минимум 4 символа", "Parol kamida 4 ta belgi bo‘lsin"],
  ["Введите имя", "Ismni kiriting"],
  ["Введите фамилию", "Familiyani kiriting"],
  ["Выберите роль", "Rolni tanlang"],
  [
    "У сотрудника есть подписи, фотоотчёты или закреплённые этапы — удалить нельзя, отключите учётную запись",
    "Bu xodimning imzolari, rasm hisobotlari yoki biriktirilgan bosqichlari bor. Ular dalil bo‘lib qolishi uchun butunlay o‘chirib bo‘lmaydi — hisobini o‘chirib qo‘ying",
  ],
  ["Нельзя отключить собственную учётную запись", "O‘zingizning hisobingizni o‘chirib bo‘lmaydi"],
  ["Нельзя удалить собственную учётную запись", "O‘zingizning hisobingizni o‘chirib bo‘lmaydi"],
  ["Роль не найдена", "Rol topilmadi"],
  ["Роль с таким названием уже есть", "Bunday nomli rol allaqachon bor"],
  ["Роль назначена пользователям — нельзя удалить", "Bu rol foydalanuvchilarga berilgan — o‘chirib bo‘lmaydi"],
  ["Название роли минимум 2 символа", "Rol nomi kamida 2 ta belgi bo‘lsin"],
  // справочники
  ["Тип вагона не найден", "Vagon turi topilmadi"],
  ["Такой тип уже существует", "Bunday tur allaqachon bor"],
  ["Тип используется вагонами — нельзя удалить", "Bu tur vagonlarda ishlatilmoqda — o‘chirib bo‘lmaydi"],
  ["Номер позиции от 1", "Bosqich raqami 1 dan boshlanadi"],
  ["Введите название позиции", "Bosqich nomini kiriting"],
  // вагоны и этапы
  ["Вагон не найден", "Vagon topilmadi"],
  ["Этап не найден", "Bosqich topilmadi"],
  ["Этап уже запущен", "Bosqich allaqachon boshlangan"],
  ["Этап уже завершён", "Bosqich allaqachon yakunlangan"],
  ["Этап не запущен", "Bosqich hali boshlanmagan"],
  ["Этап заблокирован отказом — нужен сброс", "Bosqich rad etilgan — avval kelishuvlarni qayta tiklash kerak"],
  ["Вы не назначены на этот этап", "Siz bu bosqichga tayinlanmagansiz"],
  ["Сначала согласуйте создание вагона", "Avval vagon yaratilishini tasdiqlang"],
  ["Сначала назначьте исполнителей на этап", "Avval bosqichga mas’ullarni tayinlang"],
  ["Согласование сейчас недоступно", "Hozir tasdiqlab bo‘lmaydi"],
  ["Согласование создания сейчас недоступно", "Yaratishni hozir tasdiqlab bo‘lmaydi"],
  ["Вы не согласующий создание этого вагона", "Siz bu vagon yaratilishini tasdiqlovchilar ro‘yxatida yo‘qsiz"],
  ["Дождитесь приёмки предыдущего ответственного", "Oldingi mas’ul qabul qilishini kuting"],
  ["Укажите причину отказа (от 3 символов)", "Rad etish sababini yozing (kamida 3 ta belgi)"],
  ["Укажите причину, почему день не принят (от 3 символов)", "Kun nima uchun qabul qilinmaganini yozing (kamida 3 ta belgi)"],
  ["Такого дня нет", "Bunday kun yo‘q"],
  ["Не указан день", "Kun ko‘rsatilmagan"],
  // телеграм
  ["Телеграм-бот не настроен", "Telegram bot sozlanmagan"],
  ["Telegram никто не подключил", "Telegramni hech kim ulamagan"],
  // фотоотчёты (сервер пишет по-узбекски — здесь русский вариант)
  ["Отчёт не найден", "Hisobot topilmadi"],
  ["Этот снимок уже отправлен", "Bu rasm allaqachon yuborilgan"],
  ["Неверный номер вагона", "Vagon nomeri noto‘g‘ri"],
  ["Не удалось загрузить снимок в хранилище", "Rasmni omborga yuklab bo‘lmadi"],
  ["Снимок не отправлен", "Rasm yuborilmadi"],
  ["Не удалось создать хранилище снимков", "Rasm omborini yaratib bo‘lmadi"],
  [
    "Не удалось подключиться к хранилищу снимков, попробуйте чуть позже",
    "Rasm omboriga ulanib bo‘lmadi, birozdan keyin qayta urinib ko‘ring",
  ],
  [
    "Хранилище снимков не настроено (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)",
    "Rasm ombori sozlanmagan (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)",
  ],
  ["Снимок слишком большой", "Rasm juda katta"],
  ["Неверный формат снимка", "Rasm formati noto‘g‘ri"],
  ["Укажите причину отказа (от 3 символов)", "Rad etish sababini yozing (kamida 3 harf)"],
  ["Нельзя подписать собственный снимок", "O‘zingiz olgan rasmni imzolay olmaysiz"],
  ["Разрешение камеры истекло. Сделайте снимок заново", "Kamera ruxsatining muddati o‘tgan. Rasmni qayta oling"],
  ["У вас нет права подписывать этот этап", "Bu bosqichni imzolashga ruxsatingiz yo‘q"],
  ["Этот этап уже подписал другой человек", "Bu bosqichni boshqa odam allaqachon imzoladi"],
  ["Этап уже подписан или его очередь ещё не пришла", "Bu bosqich allaqachon imzolangan yoki hali navbati kelmagan"],
  ["Один человек не может подписать оба этапа", "Bitta odam ikki bosqichni imzolay olmaydi"],
  // склад и контроль
  ["Складской отчёт ещё не пришёл", "Ombor hisoboti hali kelmagan"],
  ["Нельзя завершить собственный сеанс", "O'zingizni chiqarib bo'lmaydi"],
  ["Система временно отключена", "Tizim vaqtincha o'chirilgan"],
];

// Ошибки с числом внутри.
const PATTERNS: { ru: RegExp; uz: RegExp; toRu: string; toUz: string }[] = [
  { ru: /^Позиция №(\d+) уже существует$/, uz: /^(\d+)-bosqich allaqachon mavjud$/, toRu: "Позиция №$1 уже существует", toUz: "$1-bosqich allaqachon mavjud" },
  { ru: /^Сначала завершите этап №(\d+)$/, uz: /^Avval (\d+)-bosqichni yakunlang$/, toRu: "Сначала завершите этап №$1", toUz: "Avval $1-bosqichni yakunlang" },
  { ru: /^Сначала примите день (\d+)$/, uz: /^Avval (\d+)-kunni qabul qiling$/, toRu: "Сначала примите день $1", toUz: "Avval $1-kunni qabul qiling" },
];

const toUz = new Map<string, string>();
const toRu = new Map<string, string>();
for (const [ru, uz] of PAIRS) {
  if (!toUz.has(ru)) toUz.set(ru, uz);
  if (!toRu.has(uz)) toRu.set(uz, ru);
}

/** Текст ошибки сервера — на языке интерфейса. Незнакомый текст возвращается как есть. */
export function localizeServerError(msg: string, lang: Lang): string {
  const text = msg.trim();
  const direct = (lang === "uz" ? toUz : toRu).get(text);
  if (direct) return direct;
  for (const p of PATTERNS) {
    const from = lang === "uz" ? p.ru : p.uz;
    if (from.test(text)) return text.replace(from, lang === "uz" ? p.toUz : p.toRu);
  }
  return text;
}
