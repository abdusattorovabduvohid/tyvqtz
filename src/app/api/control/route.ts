import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { handleError, requireSuperAdmin } from "@/lib/api";
import { presenceOf, ONLINE_MIN, IDLE_MIN } from "@/lib/presence";
import { getSetting, isFestive, isSiteEnabled, LAST_BACKUP_AT, NEW_YEAR } from "@/lib/settings";
import { BACKUP_STALE_MS, LAST_BACKUP_INFO, parseBackupInfo } from "@/lib/backup";
import { NOTIFICATIONS_ENABLED } from "@/lib/features";
import { telegramWebhookHealth } from "@/lib/notify";
import { DEVICE_SELECT, deviceRow, currentDeviceId } from "@/lib/device-guard";
import { normalizeOs, parseUserAgent } from "@/lib/ua";
import { VISIT_GAP_MIN } from "@/lib/login-watch";

// Всё, что показывает панель контроля, одним запросом: состояние сайта,
// счётчики, кто в сети и последние входы. Отдельные эндпоинты на каждую
// плитку заставили бы телефон делать четыре round-trip по заводскому
// интернету вместо одного.
export async function GET() {
  try {
    const admin = await requireSuperAdmin();
    // Устройство, с которого открыта панель: в списке оно помечается
    // «Это устройство» — так сразу видно, какая из строк — вы сами.
    const myDeviceId = await currentDeviceId();

    const now = Date.now();
    const dayAgo = new Date(now - 24 * 60 * 60_000);
    const idleFrom = new Date(now - IDLE_MIN * 60_000);

    const [
      siteEnabled,
      lastBackup,
      users,
      logs,
      todayOk,
      todayFail,
      activeDevices,
      adminDevices,
      backupInfo,
      festive,
    ] = await Promise.all([
        isSiteEnabled(),
        getSetting(LAST_BACKUP_AT),
        prisma.user.findMany({
          where: { isActive: true },
          orderBy: [{ lastSeenAt: { sort: "desc", nulls: "last" } }, { lastName: "asc" }],
          select: {
            id: true,
            firstName: true,
            lastName: true,
            seh: true,
            lastSeenAt: true,
            watchLoginBy: true,
            telegramChatId: true,
            role: { select: { nameUz: true, nameRu: true, isSuperAdmin: true } },
          },
        }),
        prisma.loginLog.findMany({
          orderBy: { createdAt: "desc" },
          take: 100,
          select: {
            id: true,
            userId: true,
            deviceId: true,
            userAgent: true,
            loginTried: true,
            success: true,
            reason: true,
            ip: true,
            device: true,
            os: true,
            browser: true,
            ipCity: true,
            ipCountry: true,
            gpsLat: true,
            gpsLng: true,
            gpsAccuracy: true,
            createdAt: true,
            user: { select: { firstName: true, lastName: true } },
          },
        }),
        prisma.loginLog.count({ where: { success: true, createdAt: { gte: dayAgo } } }),
        prisma.loginLog.count({ where: { success: false, createdAt: { gte: dayAgo } } }),
        // Устройства, с которых что-то делали за последние IDLE_MIN минут:
        // по ним видно, с какого именно телефона или компьютера человек в сети.
        prisma.userDevice.findMany({
          where: { lastSeenAt: { gte: idleFrom } },
          orderBy: { lastSeenAt: "desc" },
          select: {
            id: true,
            userId: true,
            deviceId: true,
            device: true,
            os: true,
            browser: true,
            ipCity: true,
            lastSeenAt: true,
            usedByAdminId: true,
          },
        }),
        // Устройства, за которыми сидит суперадмин: их строки в журнале
        // помечаем, чтобы свои входы не путать с входами хозяина учётки.
        prisma.userDevice.findMany({
          where: { usedByAdminId: { not: null } },
          select: { userId: true, deviceId: true, usedByAdminId: true },
        }),
        getSetting(LAST_BACKUP_INFO),
        getSetting(NEW_YEAR),
      ]);

    // Здоровье уведомлений: сколько застряло в очереди, по скольким сдались
    // и кто из сотрудников не подключил телеграм — такой человек ни одного
    // уведомления не получит, и знать об этом надо заранее, а не по факту
    // сорванного срока.
    const [queued, gaveUp, noTelegram, webhook] = NOTIFICATIONS_ENABLED
      ? await Promise.all([
          prisma.notificationOutbox.count({
            where: { sentAt: null, nextTryAt: { not: null } },
          }),
          prisma.notificationOutbox.count({
            where: { sentAt: null, nextTryAt: null },
          }),
          prisma.user.findMany({
            where: { isActive: true, telegramChatId: null },
            orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
            select: { id: true, firstName: true, lastName: true, seh: true },
          }),
          telegramWebhookHealth(),
        ])
      : [
          0,
          0,
          [] as { id: string; firstName: string; lastName: string; seh: string | null }[],
          null,
        ];

    // Устройства: неодобренные — это попытки войти под чужой учёткой, их
    // показываем все. Одобренных — только счётчик: панель обновляется раз в
    // 30 секунд, и возить полсотни строк, спрятанных под раскрывашкой, по
    // заводскому интернету незачем. Список приходит по GET /api/control/devices,
    // когда суперадмин её раскроет.
    const [pendingDevices, trustedCount] = await Promise.all([
      prisma.userDevice.findMany({
        where: { approved: false },
        orderBy: { lastSeenAt: "desc" },
        take: 50,
        select: DEVICE_SELECT,
      }),
      prisma.userDevice.count({ where: { approved: true } }),
    ]);

    const devicesByUser = new Map<string, typeof activeDevices>();
    for (const d of activeDevices) {
      const list = devicesByUser.get(d.userId) ?? [];
      list.push(d);
      devicesByUser.set(d.userId, list);
    }

    // «В сети» считаем по устройствам хозяина учётки. Устройство с отметкой
    // суперадмина не в счёт: если директора ведут с компьютера админа, это
    // ещё не значит, что директор зашёл сам. Устройств нет вовсе (старый
    // сеанс, выданный до куки устройства) — судим по общей отметке.
    const people = users.map((u) => {
      const devs = devicesByUser.get(u.id) ?? [];
      const own = devs.filter((d) => !d.usedByAdminId);
      const seen = devs.length === 0 ? u.lastSeenAt : (own[0]?.lastSeenAt ?? null);
      return {
        id: u.id,
        name: `${u.lastName} ${u.firstName}`,
        seh: u.seh,
        role: u.role.nameUz,
        isSuperAdmin: u.role.isSuperAdmin,
        lastSeenAt: seen,
        state: presenceOf(seen),
        // активен только с устройства админа — сам человек не заходил
        onlyAdmin: devs.length > 0 && own.length === 0,
        devices: devs.map((d) => ({
          id: d.id,
          device: d.device,
          os: normalizeOs(d.os, d.browser),
          browser: d.browser,
          ipCity: d.ipCity,
          lastSeenAt: d.lastSeenAt,
          state: presenceOf(d.lastSeenAt),
          usedByAdminId: d.usedByAdminId,
          here: d.deviceId === myDeviceId,
        })),
        // для отбора «кто был недавно»: любая активность, в том числе админа
        anyAt: u.lastSeenAt,
      };
    });

    const adminDevice = new Map(
      adminDevices.map((d) => [`${d.userId}:${d.deviceId}`, d.usedByAdminId])
    );
    const nameOf = new Map(users.map((u) => [u.id, `${u.lastName} ${u.firstName}`]));

    return NextResponse.json({
      siteEnabled,
      newYear: isFestive(festive),
      lastBackupAt: lastBackup,
      // что восстановилось при ночной проверке и не пора ли бить тревогу
      lastBackupInfo: parseBackupInfo(backupInfo),
      backupStale: !lastBackup || now - Date.parse(lastBackup) > BACKUP_STALE_MS,
      onlineMin: ONLINE_MIN,
      counts: {
        online: people.filter((p) => p.state === "online").length,
        todayOk,
        todayFail,
      },
      // В список «кто в сети» попадают только реально активные: полсотни
      // строк «был вчера» на телефоне листать невозможно.
      people: people
        .filter((p) => p.anyAt && p.anyAt >= idleFrom)
        .map(({ anyAt: _anyAt, ...p }) => p),
      offlineCount: people.filter((p) => !p.anyAt || p.anyAt < idleFrom).length,
      watch: {
        gapMin: VISIT_GAP_MIN,
        meTelegram: Boolean(users.find((u) => u.id === admin.id)?.telegramChatId),
        people: users
          .filter((u) => u.watchLoginBy)
          .map((u) => ({
            id: u.id,
            name: `${u.lastName} ${u.firstName}`,
            by: u.watchLoginBy as string,
            byName: nameOf.get(u.watchLoginBy as string) ?? null,
          })),
        // для выбора, за кем следить, и для подписи «Админ: …» у устройств
        everyone: users.map((u) => ({ id: u.id, name: `${u.lastName} ${u.firstName}` })),
      },
      notify: {
        enabled: NOTIFICATIONS_ENABLED,
        queued,
        gaveUp,
        noTelegram: noTelegram.map((u) => ({
          id: u.id,
          name: `${u.lastName} ${u.firstName}`,
          seh: u.seh,
        })),
        webhook,
      },
      devices: {
        pending: pendingDevices.map(deviceRow),
        trustedCount,
      },
      logs: logs.map(({ user, userId, deviceId, userAgent, ...l }) => ({
        ...l,
        // Систему разбираем заново из сырого User-Agent: так и старые строки
        // показывают настоящую iOS вместо замороженной «18.6».
        os: userAgent
          ? (parseUserAgent(userAgent).os ?? l.os)
          : normalizeOs(l.os, l.browser),
        name: user ? `${user.lastName} ${user.firstName}` : null,
        byAdminId:
          userId && deviceId ? (adminDevice.get(`${userId}:${deviceId}`) ?? null) : null,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}
