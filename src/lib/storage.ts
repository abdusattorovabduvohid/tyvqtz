// Файлы в Supabase Storage — тот же проект Supabase, где лежит база.
//
// На Vercel своего диска нет (файловая система только для чтения), а класть
// снимки в Postgres — значит раздуть и базу (500 МБ на бесплатном тарифе), и
// JSON-бэкапы. Поэтому файлы — в отдельном хранилище, в базе только путь.
//
// Работаем через REST простым fetch: пакет @supabase/supabase-js ради трёх
// запросов тянуть незачем. Ключ — серверный (service role / secret): он
// обходит политики доступа, поэтому живёт только в переменных окружения
// сервера и в браузер не попадает. Браузер получает лишь подписанные ссылки
// на конкретные файлы со сроком жизни.
//
// Переменные (их создаёт и интеграция Supabase в Vercel):
//   SUPABASE_URL              — https://<проект>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY — секретный ключ проекта

import { ApiError } from "./api";

export const PHOTO_BUCKET = "photo-reports";

function config(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new ApiError(503, "Rasm ombori sozlanmagan (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY)");
  }
  return { url, key };
}

export function storageConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

// Старый ключ service_role — это JWT, его шлют ещё и в Authorization.
// Новые секретные ключи (sb_secret_…) шлют только в apikey: шлюз Supabase
// сам превращает их в токен, а в Authorization такой ключ он отвергнет.
function headers(key: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
    ...extra,
  };
}

const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");

async function failure(res: Response, what: string): Promise<never> {
  const text = await res.text().catch(() => "");
  console.error(`storage: ${what} → ${res.status} ${text.slice(0, 300)}`);
  throw new ApiError(502, "Rasm omboriga ulanib bo‘lmadi, birozdan keyin qayta urinib ko‘ring");
}

// Бакет создаём сами при первой загрузке: одним шагом меньше при настройке.
// Закрытый (public: false) — файлы открываются только по подписанной ссылке.
// Лимиты бакета — вторая линия обороны после проверки в нашем API.
let bucketReady = false;
async function ensureBucket(url: string, key: string) {
  if (bucketReady) return;
  const res = await fetch(`${url}/storage/v1/bucket`, {
    method: "POST",
    headers: headers(key, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      id: PHOTO_BUCKET,
      name: PHOTO_BUCKET,
      public: false,
      file_size_limit: 2 * 1024 * 1024,
      allowed_mime_types: ["image/jpeg"],
    }),
  });
  // 409 / «already exists» — бакет уже есть, это нормально
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    if (res.status !== 409 && !/already exists|Duplicate/i.test(text)) {
      console.error(`storage: create bucket → ${res.status} ${text.slice(0, 300)}`);
      throw new ApiError(502, "Rasm omborini yaratib bo‘lmadi");
    }
  }
  bucketReady = true;
}

export async function uploadObject(path: string, bytes: Uint8Array, contentType: string) {
  const { url, key } = config();
  const put = () =>
    fetch(`${url}/storage/v1/object/${PHOTO_BUCKET}/${encodePath(path)}`, {
      method: "POST",
      headers: headers(key, { "Content-Type": contentType, "x-upsert": "false" }),
      body: bytes as BodyInit,
    });

  let res = await put();
  if (!res.ok && !bucketReady) {
    // самая частая причина при первом запуске — бакета ещё нет
    const text = await res.text().catch(() => "");
    if (/bucket not found/i.test(text) || res.status === 404) {
      await ensureBucket(url, key);
      res = await put();
    } else {
      console.error(`storage: upload → ${res.status} ${text.slice(0, 300)}`);
      throw new ApiError(502, "Rasmni omborga yuklab bo‘lmadi");
    }
  }
  if (!res.ok) await failure(res, "upload");
  bucketReady = true;
}

// Подписанные ссылки пачкой: один запрос на всю страницу отчётов.
// Возвращает словарь путь → полная ссылка; не подписавшийся путь просто
// отсутствует (файл удалили руками — карточка покажет «нет снимка»).
export async function signedUrls(paths: string[], expiresIn = 3600): Promise<Record<string, string>> {
  const unique = [...new Set(paths.filter(Boolean))];
  if (unique.length === 0 || !storageConfigured()) return {};
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/sign/${PHOTO_BUCKET}`, {
    method: "POST",
    headers: headers(key, { "Content-Type": "application/json" }),
    body: JSON.stringify({ expiresIn, paths: unique }),
    cache: "no-store",
  });
  if (!res.ok) {
    // без ссылок страница всё равно должна открыться — подписи важнее картинок
    const text = await res.text().catch(() => "");
    console.error(`storage: sign → ${res.status} ${text.slice(0, 300)}`);
    return {};
  }
  const rows = (await res.json()) as { path?: string; signedURL?: string | null; error?: string | null }[];
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (r.path && r.signedURL) out[r.path] = `${url}/storage/v1${r.signedURL}`;
  }
  return out;
}

// Сам файл — для телеграм-архива: туда кладём ровно те байты, что
// загрузили, чтобы SHA-256 в архиве сходился.
export async function downloadObject(path: string): Promise<Uint8Array> {
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/${PHOTO_BUCKET}/${encodePath(path)}`, {
    headers: headers(key),
    cache: "no-store",
  });
  if (!res.ok) await failure(res, "download");
  return new Uint8Array(await res.arrayBuffer());
}

export async function deleteObjects(paths: string[]) {
  const list = [...new Set(paths.filter(Boolean))];
  if (list.length === 0) return;
  const { url, key } = config();
  const res = await fetch(`${url}/storage/v1/object/${PHOTO_BUCKET}`, {
    method: "DELETE",
    headers: headers(key, { "Content-Type": "application/json" }),
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) await failure(res, "delete");
}
