// Общее для фотоотчётов: и сервер, и браузер. Здесь нет ни базы, ни
// секретов — только правила и формы данных, чтобы обе стороны проверяли
// одно и то же.

/** Сколько живёт разрешение на съёмку, выданное при открытии камеры. */
export const CAPTURE_TTL_SEC = 180;

/** Длинная сторона снимка и превью, пикселей. Больше не нужно: это отчёт, не экспертиза. */
export const PHOTO_MAX_SIDE = 1280;
export const THUMB_MAX_SIDE = 480;

/** Потолок размеров на сервере. Сжатый в браузере снимок — 100–250 КБ. */
export const PHOTO_MAX_BYTES = 1_500_000;
export const THUMB_MAX_BYTES = 200_000;

export const PHOTO_STEPS = ["master", "otk"] as const;
export type PhotoStep = (typeof PHOTO_STEPS)[number];

export const PHOTO_STATUSES = ["master", "otk", "done", "rejected"] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export function asPhotoStatus(value: string): PhotoStatus {
  return (PHOTO_STATUSES as readonly string[]).includes(value) ? (value as PhotoStatus) : "master";
}

/** Цвет значка статуса — один и тот же в списке и в акте. */
export const PHOTO_STATUS_COLOR: Record<PhotoStatus, string> = {
  master: "yellow",
  otk: "steel",
  done: "teal",
  rejected: "red",
};

/** Номер вагона: без пробелов и в верхнем регистре — так «00 465» и «00465» совпадут. */
export function normalizeWagonNumber(raw: string): string {
  return String(raw ?? "").replace(/\s+/g, "").toUpperCase();
}

export function isValidWagonNumber(raw: string): boolean {
  return /^[0-9A-ZА-ЯЁ-]{3,20}$/.test(normalizeWagonNumber(raw));
}

/** Человек в отчёте: фамилия с инициалами, роль и цех. */
export interface PhotoPerson {
  name: string;
  roleUz: string;
  roleRu: string | null;
  seh: string | null;
}

export interface PhotoSignDTO {
  step: PhotoStep;
  decision: "accepted" | "rejected";
  comment: string | null;
  signedAt: string;
  by: PhotoPerson;
}

export interface PhotoReportDTO {
  id: string;
  wagonNumber: string;
  status: PhotoStatus;
  createdAt: string; // время снимка по серверу
  by: PhotoPerson;
  byMe: boolean;
  kb: number;
  thumbUrl: string | null;
  photoUrl: string | null;
  removed: boolean; // снимка в Storage уже нет — он только в телеграм-архиве
  archived: boolean; // отправлен в телеграм-архив
  archiveUrl: string | null; // ссылка на сообщение архива (если группа — супергруппа)
  signs: PhotoSignDTO[];
  canSign: boolean; // сейчас очередь этого пользователя
}

/** Что пользователь может делать в разделе. */
export interface PhotoCaps {
  view: boolean;
  create: boolean;
  del: boolean;
  master: boolean;
  otk: boolean;
}

export type PhotoScope = "mine" | "wait" | "all";

export interface PhotoListResponse {
  reports: PhotoReportDTO[];
  waitCount: number;
}

export interface CaptureTokenResponse {
  token: string;
  serverNow: number;
  expiresAt: number;
}
