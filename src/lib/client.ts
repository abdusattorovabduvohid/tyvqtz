"use client";

import { notifications } from "@mantine/notifications";
import { DEFAULT_LANG, translate, type Lang } from "@/lib/i18n/translations";
import { localizeServerError } from "@/lib/i18n/server-errors";

/**
 * Язык интерфейса вне React-дерева.
 *
 * Хук useI18n здесь недоступен, но <html lang> всегда актуален: его ставит
 * сервер и переключает I18nProvider. Отдельное состояние заводить не нужно.
 */
function currentLang(): Lang {
  const lang = typeof document === "undefined" ? "" : document.documentElement.lang;
  return lang === "ru" || lang === "uz" ? lang : DEFAULT_LANG;
}

/** Сервер ответил ошибкой. status нужен вызывающему: 409 у фотоотчёта — «уже отправлено», то есть успех. */
export class RequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/**
 * Запрос не дошёл до сервера: нет сети или она оборвалась.
 *
 * Раньше это была голая TypeError браузера, и сотрудник видел английское
 * «Failed to fetch» — каждые двадцать секунд, пока опрос страницы бился
 * в пропавший интернет.
 */
export class NetworkError extends Error {}

// ── Состояние связи — для плашки «Нет интернета» в шапке ──
//
// since — время последнего удачного ответа: плашка пишет, на какой момент
// данные на экране. Подписчиков дёргаем только при смене offline, а не на
// каждый удачный опрос.
export interface NetState {
  offline: boolean;
  since: number | null;
}
let net: NetState = { offline: false, since: null };
let lastOk: number | null = null;
const listeners = new Set<() => void>();

function setOffline(offline: boolean) {
  if (offline === net.offline) return;
  net = { offline, since: offline ? lastOk : null };
  listeners.forEach((l) => l());
}
export function subscribeNet(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function getNet(): NetState {
  return net;
}

// Сессия кончилась (или её закрыл админ) — ведём на вход, а не сыплем
// ошибками. Один раз: параллельные опросы не должны дёргать переход.
let leaving = false;
function goLogin() {
  if (leaving || typeof window === "undefined") return;
  if (window.location.pathname.startsWith("/login")) return;
  leaving = true;
  const from = window.location.pathname + window.location.search;
  window.location.assign(`/login?from=${encodeURIComponent(from)}`);
}

/** Тонкая обёртка над fetch для клиентских компонентов. */
export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      headers: {
        ...(options.body && !(options.body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
        ...options.headers,
      },
    });
  } catch (e) {
    // отмену запроса самим кодом за обрыв сети не считаем
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    setOffline(true);
    throw new NetworkError(translate(currentLang(), "net.failed"));
  }
  lastOk = Date.now();
  setOffline(false);

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const data = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    // /api/auth/* отвечает 401 на неверный пароль — это не «сессия кончилась»
    if (res.status === 401 && !url.startsWith("/api/auth/")) goLogin();
    const lang = currentLang();
    const msg = typeof data?.error === "string" ? localizeServerError(data.error, lang) : "";
    throw new RequestError(
      msg || translate(lang, "common.requestFailed", { code: res.status }),
      res.status
    );
  }
  return data as T;
}

/**
 * Показать пользователю ошибку из catch.
 *
 * В catch прилетает unknown, и это не обязательно Error: оборванная сеть,
 * отменённый промис, объект из чужой библиотеки. Раньше каждый обработчик
 * писался как `catch (e: any)` и читал `.message` вслепую — на нестандартном
 * значении сотрудник видел в уведомлении «undefined» и не понимал, что
 * случилось. Здесь тип разбирается один раз, и всегда есть запасной текст.
 */
export function showError(e: unknown, title?: string): void {
  if (leaving) return; // уже уходим на вход — уведомление не успеют прочитать
  const message = e instanceof Error && e.message ? e.message : String(e ?? "");
  notifications.show({
    color: "red",
    title,
    message: message || translate(currentLang(), "common.error"),
  });
}

/**
 * Ошибка фонового перечитывания (опрос раз в 20 секунд).
 *
 * Обрыв сети здесь не показываем: про него говорит плашка в шапке, а не
 * стопка красных уведомлений. Прочие ошибки — не чаще раза в минуту на одно
 * и то же сообщение, иначе опрос повторял бы его каждые двадцать секунд.
 */
let lastLoadMsg = "";
let lastLoadAt = 0;
export function showLoadError(e: unknown): void {
  if (e instanceof NetworkError) return;
  const message = e instanceof Error ? e.message : String(e ?? "");
  const now = Date.now();
  if (message === lastLoadMsg && now - lastLoadAt < 60_000) return;
  lastLoadMsg = message;
  lastLoadAt = now;
  showError(e);
}

/** Текст ошибки из catch — для показа внутри окна, а не уведомлением. */
export function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : translate(currentLang(), "common.error");
}
