// Разбор User-Agent: устройство, система, браузер.
//
// Своими руками, без библиотеки: нам нужно четыре строки для журнала, а не
// полноценное определение устройства. Готовый парсер тянул бы в бандл
// мегабайт таблиц ради этого.
//
// ВАЖНО про модель телефона:
//   Android — модель в UA есть: «Linux; Android 13; SM-A536B».
//   iPhone  — модели НЕТ и не будет: Apple намеренно отдаёт всем один
//             «iPhone». Отличить iPhone 11 от iPhone 16 невозможно.
//   Свежий Chrome на Android модель тоже прячет, подставляя «K». Тогда
//             её отдаёт заголовок Sec-CH-UA-Model — см. parseClientHints.

export interface DeviceInfo {
  device: string | null; // «Samsung SM-A536B», «iPhone», «Kompyuter»
  os: string | null; // «Android 13», «iOS 17.5», «Windows 10»
  browser: string | null; // «Chrome 129», «Safari 17.5»
}

// Коды моделей ни о чём не говорят, поэтому подписываем хотя бы производителя.
function vendorOf(model: string): string | null {
  if (/^SM-/i.test(model)) return "Samsung";
  if (/^(Redmi|POCO|M\d{4}|2\d{6})/i.test(model)) return "Xiaomi";
  if (/^(RMX|realme)/i.test(model)) return "realme";
  if (/^(CPH|OPPO)/i.test(model)) return "OPPO";
  if (/^(V\d{4}|vivo)/i.test(model)) return "vivo";
  if (/^(ELE|ANA|NOH|LIO|VOG|JNY|STK|DRA)/i.test(model)) return "Huawei";
  if (/^(Infinix|X6\d{3})/i.test(model)) return "Infinix";
  if (/^(TECNO|CK\d)/i.test(model)) return "TECNO";
  if (/^Pixel/i.test(model)) return "Google";
  return null;
}

function androidModel(ua: string): string | null {
  // «Linux; Android 13; SM-A536B Build/…» или «…; SM-A536B)»
  const m = ua.match(/Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/i);
  const raw = m?.[1]?.trim();
  if (!raw) return null;
  // «K» — заглушка урезанного User-Agent новых версий Chrome, не модель
  if (raw === "K" || raw.length < 2) return null;
  return raw;
}

function browserOf(ua: string): string | null {
  // Порядок важен: Edge и Opera тоже пишут о себе «Chrome», а Chrome —
  // «Safari». Кто представляется чужим именем, того проверяем первым.
  const rules: Array<[RegExp, string]> = [
    [/Edg(?:A|iOS)?\/([\d.]+)/, "Edge"],
    [/OPR\/([\d.]+)|Opera\/([\d.]+)/, "Opera"],
    [/SamsungBrowser\/([\d.]+)/, "Samsung Internet"],
    [/YaBrowser\/([\d.]+)/, "Yandex"],
    [/Firefox\/([\d.]+)|FxiOS\/([\d.]+)/, "Firefox"],
    [/(?:Chrome|CriOS)\/([\d.]+)/, "Chrome"],
    [/Version\/([\d.]+).*Safari/, "Safari"],
  ];
  for (const [re, name] of rules) {
    const m = ua.match(re);
    if (m) {
      const major = (m[1] ?? m[2] ?? "").split(".")[0];
      return major ? `${name} ${major}` : name;
    }
  }
  return null;
}

// С iOS 26 Safari замораживает версию системы в User-Agent на «18_6»:
// iPhone на iOS 27 представляется как iOS 18.6. Настоящая версия осталась
// только в «Version/27.1» — это версия Safari, а она у Apple теперь совпадает
// с версией iOS. У Chrome и других браузеров на iPhone «Version/» нет, и
// честнее написать «18.6+», чем выдать устаревшую цифру за точную.
const FROZEN_IOS = "18_6";
const FIRST_FROZEN_MAJOR = 26;

function iosVersion(ua: string, raw: string): string {
  const safari = ua.match(/Version\/(\d+)(?:\.(\d+))?/);
  if (safari && Number(safari[1]) >= FIRST_FROZEN_MAJOR) {
    const minor = safari[2] && safari[2] !== "0" ? `.${safari[2]}` : "";
    return `iOS ${safari[1]}${minor}`;
  }
  if (raw === FROZEN_IOS && !safari) return "iOS 18.6+";
  return `iOS ${raw.replace(/_/g, ".")}`;
}

// То же для строк, разобранных до этой правки: в UserDevice исходного
// User-Agent нет, есть только «iOS 18.6» и «Safari 27». Из второго и
// восстанавливаем версию.
export function normalizeOs(os: string | null, browser: string | null): string | null {
  if (os !== "iOS 18.6") return os;
  const m = browser?.match(/^Safari (\d+)$/);
  if (m && Number(m[1]) >= FIRST_FROZEN_MAJOR) return `iOS ${m[1]}`;
  return os;
}

export function parseUserAgent(ua: string | null | undefined): DeviceInfo {
  if (!ua) return { device: null, os: null, browser: null };

  const browser = browserOf(ua);

  // iOS: версия пишется через подчёркивания — «iPhone OS 17_5»
  const ios = ua.match(/(iPhone|iPad|iPod).*?OS ([\d_]+)/i);
  if (ios) {
    return {
      device: ios[1], // модели тут не будет никогда — так решила Apple
      os: iosVersion(ua, ios[2]),
      browser,
    };
  }

  const android = ua.match(/Android ([\d.]+)/i);
  if (android) {
    const model = androidModel(ua);
    const vendor = model ? vendorOf(model) : null;
    return {
      device: model ? (vendor ? `${vendor} ${model}` : model) : "Android",
      os: `Android ${android[1]}`,
      browser,
    };
  }

  if (/Windows NT 10/.test(ua)) return { device: "Kompyuter", os: "Windows 10/11", browser };
  if (/Windows NT/.test(ua)) return { device: "Kompyuter", os: "Windows", browser };
  if (/Macintosh/.test(ua)) return { device: "Mac", os: "macOS", browser };
  if (/Linux/.test(ua)) return { device: "Kompyuter", os: "Linux", browser };

  return { device: null, os: null, browser };
}

// Sec-CH-UA-Model отдаёт модель там, где Chrome урезал её в User-Agent.
// Заголовок приходит, только если мы попросили его через Accept-CH
// (см. next.config.mjs). Значение — в кавычках: "SM-A536B".
export function modelFromClientHint(hint: string | null | undefined): string | null {
  if (!hint) return null;
  const model = hint.replace(/^"|"$/g, "").trim();
  if (!model || model === "K") return null;
  const vendor = vendorOf(model);
  return vendor ? `${vendor} ${model}` : model;
}

// Модель iPhone по размеру экрана.
//
// В User-Agent модели нет, но у каждого поколения свой экран в CSS-пикселях,
// и его браузер отдаёт (screen.width/height + devicePixelRatio). Отличить
// получается не модель, а группу с одинаковым экраном: iPhone 17 и 16 Pro
// неразличимы. Включённый «Увеличенный» режим дисплея (Display Zoom) даёт
// экран младшей модели — поэтому это догадка, а не факт.
const IPHONE_SCREENS: Record<string, string> = {
  "320x568@2": "iPhone SE (1)",
  "375x667@2": "iPhone SE / 8",
  "414x736@3": "iPhone 8 Plus",
  "375x812@3": "iPhone X / 11 Pro / 12 mini / 13 mini",
  "414x896@2": "iPhone XR / 11",
  "414x896@3": "iPhone XS Max / 11 Pro Max",
  "390x844@3": "iPhone 12 / 13 / 14 / 16e",
  "428x926@3": "iPhone 12–13 Pro Max / 14 Plus",
  "393x852@3": "iPhone 14 Pro / 15 / 15 Pro / 16",
  "430x932@3": "iPhone 14 Pro Max / 15 Plus / 15 Pro Max / 16 Plus",
  "402x874@3": "iPhone 17 / 17 Pro / 16 Pro",
  "420x912@3": "iPhone Air",
  "440x956@3": "iPhone 17 Pro Max / 16 Pro Max",
};

export function iphoneByScreen(w: number, h: number, dpr: number): string {
  // Ширина и высота зависят от поворота — приводим к портрету.
  const short = Math.round(Math.min(w, h));
  const long = Math.round(Math.max(w, h));
  return IPHONE_SCREENS[`${short}x${long}@${Math.round(dpr)}`] ?? `iPhone (${short}×${long})`;
}
