// Фотоотчёты: права, разрешение на съёмку, выборки и чистка старых снимков.
// Схема и смысл — в prisma/schema.prisma (PhotoReport).

import { randomUUID } from "crypto";
import { SignJWT, jwtVerify } from "jose";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./api";
import type { SessionUser } from "./auth";
import { can, type SessionRole } from "./permissions";
import { getSetting, setSetting } from "./settings";
import { deleteObjects, signedUrls, storageConfigured } from "./storage";
import { archiveChat, archiveLink } from "./photo-archive";
import { tellSuperAdmins } from "./notify";
import {
  CAPTURE_TTL_SEC,
  asPhotoStatus,
  normalizeWagonNumber,
  type PhotoCaps,
  type PhotoPerson,
  type PhotoReportDTO,
  type PhotoScope,
  type PhotoStep,
} from "./photo-common";

// Шаги подписи по порядку и секция прав, которая их открывает.
export const STEP_SECTION: Record<PhotoStep, string> = {
  master: "photo-master",
  otk: "photo-otk",
};
export const NEXT_STATUS: Record<PhotoStep, string> = { master: "otk", otk: "done" };

export function photoCaps(role: Pick<SessionRole, "isSuperAdmin" | "permissions">): PhotoCaps {
  return {
    view: can(role, "photo-reports", "view"),
    create: can(role, "photo-reports", "create"),
    // отчёт — доказательство: удалить его может только суперадмин
    del: role.isSuperAdmin,
    master: can(role, STEP_SECTION.master, "update"),
    otk: can(role, STEP_SECTION.otk, "update"),
  };
}

// ─────────────────────── Разрешение на съёмку ───────────────────────
//
// Камера на странице открывается только после того, как сервер выдал
// одноразовое разрешение на CAPTURE_TTL_SEC секунд. В нём — кто снимает и
// серверное время: по нему браузер ставит штамп на снимок, а телефонные часы
// никого не интересуют. jti разрешения становится captureId отчёта (unique),
// так что одно разрешение дважды не сработает.
//
// Ключ — производный от JWT_SECRET: токен сессии не годится как разрешение
// на съёмку и наоборот.
const captureKey = new TextEncoder().encode(
  `${process.env.JWT_SECRET ?? "dev-secret-change-me"}:photo-capture`
);
// Запас на саму отправку: снимок сделали на последней секунде, а слабый
// заводской интернет тянул его ещё полминуты.
const UPLOAD_GRACE_SEC = 30;

export async function issueCaptureToken(userId: string) {
  const now = Date.now();
  const expiresAt = now + CAPTURE_TTL_SEC * 1000;
  const token = await new SignJWT({ typ: "photo-capture" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(Math.floor(expiresAt / 1000))
    .sign(captureKey);
  return { token, serverNow: now, expiresAt };
}

/** Проверяет разрешение и возвращает его jti. */
export async function verifyCaptureToken(token: string, userId: string): Promise<string> {
  try {
    const { payload } = await jwtVerify(token, captureKey, { clockTolerance: UPLOAD_GRACE_SEC });
    if (payload.typ !== "photo-capture" || payload.sub !== userId || !payload.jti) throw new Error("bad");
    return payload.jti;
  } catch {
    throw new ApiError(400, "Kamera ruxsatining muddati o‘tgan. Rasmni qayta oling");
  }
}

// ─────────────────────────── Выборки ───────────────────────────

const PERSON = {
  select: {
    firstName: true,
    lastName: true,
    middleName: true,
    seh: true,
    role: { select: { nameUz: true, nameRu: true } },
  },
} as const;

const INCLUDE = {
  user: PERSON,
  signs: { orderBy: { signedAt: "asc" }, include: { user: PERSON } },
} satisfies Prisma.PhotoReportInclude;

type Row = Prisma.PhotoReportGetPayload<{ include: typeof INCLUDE }>;
type PersonRow = Row["user"];

const LIMIT = 60;

function person(u: PersonRow): PhotoPerson {
  const initials = [u.firstName?.[0], u.middleName?.[0]].filter(Boolean).map((c) => `${c}.`);
  return {
    name: [u.lastName, ...initials].join(" "),
    roleUz: u.role.nameUz,
    roleRu: u.role.nameRu,
    seh: u.seh,
  };
}

// Что ждёт подписи именно этого человека. Свой снимок не подписывают, а
// мастер, подписавший отчёт, не может подписать его ещё и за СТТК.
function waitWhere(userId: string, caps: PhotoCaps): Prisma.PhotoReportWhereInput | null {
  const steps = (Object.keys(STEP_SECTION) as PhotoStep[]).filter((s) => caps[s]);
  if (steps.length === 0) return null;
  return { status: { in: steps }, userId: { not: userId }, signs: { none: { userId } } };
}

function canSign(r: Row, userId: string, caps: PhotoCaps): boolean {
  const status = asPhotoStatus(r.status);
  if (status !== "master" && status !== "otk") return false;
  return caps[status] && r.userId !== userId && !r.signs.some((s) => s.userId === userId);
}

function toDTO(r: Row, userId: string, caps: PhotoCaps, urls: Record<string, string>): PhotoReportDTO {
  return {
    id: r.id,
    wagonNumber: r.wagonNumber,
    status: asPhotoStatus(r.status),
    createdAt: r.createdAt.toISOString(),
    by: person(r.user),
    byMe: r.userId === userId,
    kb: Math.round(r.bytes / 1024),
    thumbUrl: r.thumbPath ? urls[r.thumbPath] ?? null : null,
    photoUrl: r.photoPath ? urls[r.photoPath] ?? null : null,
    removed: !r.photoPath,
    archived: Boolean(r.archivedAt),
    archiveUrl: archiveLink(r.archiveChat, r.archiveMsgId),
    signs: r.signs.map((s) => ({
      step: s.step === "otk" ? "otk" : "master",
      decision: s.decision === "rejected" ? "rejected" : "accepted",
      comment: s.comment,
      signedAt: s.signedAt.toISOString(),
      by: person(s.user),
    })),
    canSign: canSign(r, userId, caps),
  };
}

export async function listPhotoReports(
  user: SessionUser,
  scope: PhotoScope,
  q = ""
): Promise<PhotoReportDTO[]> {
  const caps = photoCaps(user.role);
  let where: Prisma.PhotoReportWhereInput;
  if (scope === "mine") {
    if (!caps.create) return [];
    where = { userId: user.id };
  } else if (scope === "wait") {
    const w = waitWhere(user.id, caps);
    if (!w) return [];
    where = w;
  } else {
    if (!caps.view) return [];
    const n = normalizeWagonNumber(q);
    where = n ? { wagonNumber: { contains: n } } : {};
  }

  const rows = await prisma.photoReport.findMany({
    where,
    include: INCLUDE,
    // ждущие — самые старые сверху: их дольше всех не подписывают
    orderBy: { createdAt: scope === "wait" ? "asc" : "desc" },
    take: LIMIT,
  });
  const urls = await signedUrls(
    rows.flatMap((r) => [r.thumbPath, r.photoPath]).filter((p): p is string => Boolean(p))
  );
  return rows.map((r) => toDTO(r, user.id, caps, urls));
}

export async function waitCount(user: SessionUser): Promise<number> {
  const w = waitWhere(user.id, photoCaps(user.role));
  return w ? prisma.photoReport.count({ where: w }) : 0;
}

/** Подсказки к полю номера: вагоны из системы и номера из прошлых отчётов. */
export async function wagonSuggestions(): Promise<string[]> {
  const [wagons, recent] = await Promise.all([
    prisma.wagon.findMany({ select: { number: true }, orderBy: { createdAt: "desc" }, take: 200 }),
    // distinct у Prisma на Postgres считается в памяти и читает всю таблицу —
    // проще взять последние отчёты и убрать повторы здесь
    prisma.photoReport.findMany({
      select: { wagonNumber: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  ]);
  const all = [...wagons.map((w) => normalizeWagonNumber(w.number)), ...recent.map((r) => r.wagonNumber)];
  return [...new Set(all.filter(Boolean))];
}

// ───────────────────────── Место в хранилище ─────────────────────────
//
// Снимки хранятся бессрочно. Бесплатный Supabase Storage — 1 ГБ; когда он
// заполнен на 85%, ежедневный крон удаляет из Storage самые старые снимки,
// которые УЖЕ лежат в телеграм-архиве, пока не останется 70%. Карточка такого
// отчёта ведёт в архив. Неархивированный снимок не удаляется никогда — если
// места всё равно не хватает, суперадмину приходит предупреждение.
export const PHOTO_QUOTA_BYTES = 1024 ** 3;
const OFFLOAD_FROM = 0.85;
const OFFLOAD_TO = 0.7;
const ALERT_FROM = 0.8;
const STORAGE_ALERT_AT = "photo_storage_alert_at";

export async function storageUsedBytes(): Promise<number> {
  const a = await prisma.photoReport.aggregate({
    _sum: { bytes: true },
    where: { photoPath: { not: null } },
  });
  return a._sum.bytes ?? 0;
}

/** Сводка для суперадмина: сколько занято и как дела с архивом. */
export async function storageSummary() {
  const [used, chat, unarchived] = await Promise.all([
    storageUsedBytes(),
    archiveChat(),
    prisma.photoReport.count({ where: { archivedAt: null, status: { in: ["done", "rejected"] } } }),
  ]);
  return { used, quota: PHOTO_QUOTA_BYTES, archive: Boolean(chat), unarchived };
}

export async function offloadArchivedPhotos(): Promise<{ used: number; freed: number }> {
  if (!storageConfigured()) return { used: 0, freed: 0 };
  const used = await storageUsedBytes();
  if (used < PHOTO_QUOTA_BYTES * OFFLOAD_FROM) return { used, freed: 0 };

  const need = used - PHOTO_QUOTA_BYTES * OFFLOAD_TO;
  const rows = await prisma.photoReport.findMany({
    where: { archivedAt: { not: null }, photoPath: { not: null } },
    orderBy: { createdAt: "asc" },
    select: { id: true, photoPath: true, thumbPath: true, bytes: true },
    take: 3000,
  });
  const pick: typeof rows = [];
  let sum = 0;
  for (const r of rows) {
    if (sum >= need) break;
    pick.push(r);
    sum += r.bytes;
  }
  // пачками: по одному запросу на полтысячи файлов
  for (let i = 0; i < pick.length; i += 500) {
    const part = pick.slice(i, i + 500);
    await deleteObjects(part.flatMap((r) => [r.photoPath, r.thumbPath]).filter((p): p is string => Boolean(p)));
    await prisma.photoReport.updateMany({
      where: { id: { in: part.map((r) => r.id) } },
      data: { photoPath: null, thumbPath: null },
    });
  }
  return { used: used - sum, freed: pick.length };
}

/** Раз в неделю, пока хранилище заполнено больше чем на 80%. */
export async function storageAlert(used: number): Promise<boolean> {
  if (used < PHOTO_QUOTA_BYTES * ALERT_FROM) return false;
  const last = await getSetting(STORAGE_ALERT_AT);
  if (last && Date.now() - Date.parse(last) < 7 * 86_400_000) return false;
  const pct = Math.round((used / PHOTO_QUOTA_BYTES) * 100);
  const mb = Math.round(used / 1024 / 1024);
  const archive = await archiveChat();
  await tellSuperAdmins(
    [
      `<b>📦 Rasm ombori ${pct}% to‘ldi</b>`,
      "",
      `Band: ${mb} MB / ${Math.round(PHOTO_QUOTA_BYTES / 1024 / 1024)} MB.`,
      archive
        ? "Telegram arxivdagi eski rasmlar bo‘shatildi, lekin joy baribir yetmayapti: arxivga hali tushmagan (imzosi tugamagan) rasmlar ko‘p."
        : "Telegram arxiv ulanmagan, shuning uchun joyni bo‘shatib bo‘lmaydi. Arxiv guruhiga botni qo‘shib, u yerda /arxiv yuboring.",
    ].join("\n"),
    "/dashboard/photo-reports"
  );
  await setSetting(STORAGE_ALERT_AT, new Date().toISOString());
  return true;
}

// ─────────────────────────── Акт (dalolatnoma) ───────────────────────────
//
// Страница для проверки: снимок, полная цепочка подписей с ФИО, должностью,
// цехом и временем по Ташкенту, отпечаток SHA-256 и ссылка на архив.

const FULL_PERSON = {
  select: {
    firstName: true,
    lastName: true,
    middleName: true,
    seh: true,
    role: { select: { nameUz: true, nameRu: true } },
  },
} as const;

export async function getPhotoAct(user: SessionUser, id: string) {
  const r = await prisma.photoReport.findUnique({
    where: { id },
    include: {
      user: FULL_PERSON,
      signs: { orderBy: { signedAt: "asc" }, include: { user: FULL_PERSON } },
    },
  });
  if (!r) return null;
  // акт видят те, кому видны все отчёты, участники самого отчёта и тот,
  // чьей подписи отчёт сейчас ждёт (он видит его во вкладке «Ждут меня»)
  const caps = photoCaps(user.role);
  const involved = r.userId === user.id || r.signs.some((s) => s.userId === user.id);
  const waitsForMe = (r.status === "master" && caps.master) || (r.status === "otk" && caps.otk);
  if (!caps.view && !involved && !waitsForMe) return null;

  const urls = r.photoPath ? await signedUrls([r.photoPath]) : {};
  const fio = (u: typeof r.user) => ({
    name: [u.lastName, u.firstName, u.middleName].filter(Boolean).join(" "),
    roleUz: u.role.nameUz,
    roleRu: u.role.nameRu,
    seh: u.seh,
  });
  return {
    id: r.id,
    wagonNumber: r.wagonNumber,
    status: asPhotoStatus(r.status),
    createdAt: r.createdAt.toISOString(),
    by: fio(r.user),
    device: r.device,
    kb: Math.round(r.bytes / 1024),
    sha256: r.sha256,
    photoUrl: r.photoPath ? urls[r.photoPath] ?? null : null,
    archivedAt: r.archivedAt?.toISOString() ?? null,
    archiveUrl: archiveLink(r.archiveChat, r.archiveMsgId),
    signs: r.signs.map((s) => ({
      step: s.step === "otk" ? ("otk" as const) : ("master" as const),
      decision: s.decision === "rejected" ? ("rejected" as const) : ("accepted" as const),
      comment: s.comment,
      signedAt: s.signedAt.toISOString(),
      device: s.device,
      by: fio(s.user),
    })),
  };
}
export type PhotoAct = NonNullable<Awaited<ReturnType<typeof getPhotoAct>>>;
