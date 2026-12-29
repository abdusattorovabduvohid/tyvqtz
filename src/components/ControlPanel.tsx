"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Card,
  Group,
  Loader,
  Pill,
  ScrollArea,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconBell,
  IconChristmasTree,
  IconDatabase,
  IconDeviceMobile,
  IconEye,
  IconLogout,
  IconUsers,
} from "@tabler/icons-react";
import { apiFetch, showError, showLoadError } from "@/lib/client";
import { useI18n } from "@/components/I18nProvider";
import { useShowNewYear } from "@/components/NewYear";

type PresenceState = "online" | "idle" | "offline";

// Устройство, с которого человек был активен в последние минуты.
interface PersonDevice {
  id: string;
  device: string | null;
  os: string | null;
  browser: string | null;
  ipCity: string | null;
  lastSeenAt: string;
  state: PresenceState;
  // за устройством сидит суперадмин под чужой учёткой
  usedByAdminId: string | null;
  // с него сейчас открыта эта панель
  here: boolean;
}

interface Person {
  id: string;
  name: string;
  seh: string | null;
  role: string;
  isSuperAdmin: boolean;
  // по устройствам самого человека, без устройств админа
  lastSeenAt: string | null;
  state: PresenceState;
  // активен только с устройства админа — сам не заходил
  onlyAdmin: boolean;
  devices: PersonDevice[];
}

interface LogRow {
  id: string;
  name: string | null;
  loginTried: string;
  success: boolean;
  reason: string | null;
  ip: string | null;
  device: string | null;
  os: string | null;
  browser: string | null;
  ipCity: string | null;
  ipCountry: string | null;
  gpsLat: number | null;
  gpsLng: number | null;
  gpsAccuracy: number | null;
  createdAt: string;
  // вход был с устройства, отмеченного как устройство этого суперадмина
  byAdminId: string | null;
}

interface DeviceRow {
  id: string;
  name: string;
  login: string;
  device: string | null;
  os: string | null;
  browser: string | null;
  ipCity: string | null;
  attempts: number;
  firstSeenAt: string;
  lastSeenAt: string;
  usedByAdminId: string | null;
}

interface ControlData {
  siteEnabled: boolean;
  // новогоднее оформление сайта
  newYear: boolean;
  devices: {
    // попытки войти под чужой учёткой — ждут решения суперадмина
    pending: DeviceRow[];
    // одобренных бывает полсотни, и нужны они редко: сам список приходит
    // по GET /api/control/devices, когда суперадмин его раскроет
    trustedCount: number;
  };
  lastBackupAt: string | null;
  // что восстановилось при ночной проверке копии (воркфлоу db-backup.yml)
  lastBackupInfo: { tables: number; rows: number; kb: number } | null;
  // копии нет больше двух суток
  backupStale: boolean;
  onlineMin: number;
  counts: { online: number; todayOk: number; todayFail: number };
  people: Person[];
  offlineCount: number;
  // «Сообщать о заходе»: за кем следим и кто получает сообщения
  watch: {
    gapMin: number;
    meTelegram: boolean;
    people: { id: string; name: string; by: string; byName: string | null }[];
    everyone: { id: string; name: string }[];
  };
  logs: LogRow[];
  notify: {
    enabled: boolean;
    // ждут повтора
    queued: number;
    // попытки исчерпаны — доставить не удалось
    gaveUp: number;
    // сотрудники без телеграма: до них уведомления не дойдут
    noTelegram: { id: string; name: string; seh: string | null }[];
    // состояние вебхука бота: без него не работает привязка телеграма
    webhook: {
      ok: boolean;
      url: string | null;
      expected: string;
      pending: number;
      lastError: string | null;
      lastErrorAt: string | null;
    } | null;
  };
}

// Панель открыта на экране подолгу, поэтому обновляем её сами. 30 секунд —
// заметно быстрее, чем человек успеет усомниться в цифрах, и достаточно
// редко, чтобы не жечь лимиты Supabase.
const REFRESH_MS = 30_000;

type Translate = (key: string, params?: Record<string, string | number>) => string;

function timeAgo(iso: string | null, t: Translate): string {
  if (!iso) return "—";
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return t("control.justNow");
  if (min < 60) return t("control.minAgo", { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t("control.hoursAgo", { n: h });
  return new Date(iso).toLocaleString();
}

const STATE_COLOR: Record<PresenceState, string> = {
  online: "green",
  idle: "yellow",
  offline: "gray",
};

function deviceLine(l: Pick<LogRow, "device" | "os" | "browser">): string {
  return [l.device, l.os, l.browser].filter(Boolean).join(" · ") || "—";
}

export function ControlPanel({ meId }: { meId: string }) {
  const { t } = useI18n();
  const [data, setData] = useState<ControlData | null>(null);
  const [busy, setBusy] = useState(false);
  // Список одобренных устройств: null — ещё не раскрывали, грузим по нажатию.
  const [trusted, setTrusted] = useState<DeviceRow[] | null>(null);
  const [trustedBusy, setTrustedBusy] = useState(false);
  // строка поиска в выборе «за кем следить»: сбрасываем после выбора
  const [watchSearch, setWatchSearch] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<ControlData>("/api/control"));
    } catch (e) {
      showLoadError(e); // фоновый опрос: без всплывашки каждые N секунд
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  async function toggleSite(enabled: boolean) {
    setBusy(true);
    try {
      await apiFetch("/api/control/site", {
        method: "POST",
        body: JSON.stringify({ enabled }),
      });
      notifications.show({
        color: enabled ? "teal" : "red",
        message: enabled ? t("control.siteOnDone") : t("control.siteOffDone"),
      });
      await load();
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  const showNewYear = useShowNewYear();
  async function toggleNewYear(enabled: boolean) {
    setBusy(true);
    try {
      await apiFetch("/api/control/new-year", { method: "POST", body: JSON.stringify({ enabled }) });
      showNewYear(enabled);
      setData((d) => d && { ...d, newYear: enabled });
      notifications.show({ color: "teal", message: t(enabled ? "control.nyOnDone" : "control.nyOffDone") });
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  function confirmKick(p: Person) {
    modals.openConfirmModal({
      title: t("control.kickTitle"),
      children: <Text size="sm">{t("control.kickBody", { name: p.name })}</Text>,
      labels: { confirm: t("control.kick"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await apiFetch("/api/control/kick", {
            method: "POST",
            body: JSON.stringify({ userId: p.id }),
          });
          notifications.show({ color: "orange", message: t("control.kickDone") });
          await load();
        } catch (e) {
          showError(e);
        }
      },
    });
  }

  async function loadTrusted() {
    setTrustedBusy(true);
    try {
      const r = await apiFetch<{ devices: DeviceRow[] }>("/api/control/devices");
      setTrusted(r.devices);
    } catch (e) {
      showError(e);
    } finally {
      setTrustedBusy(false);
    }
  }

  function toggleTrusted() {
    if (trusted) setTrusted(null);
    else loadTrusted();
  }

  async function deviceAction(d: DeviceRow, action: "approve" | "remove") {
    try {
      await apiFetch("/api/control/devices", {
        method: "POST",
        body: JSON.stringify({ id: d.id, action }),
      });
      // Список раскрыт — он тоже мог измениться этим же нажатием.
      if (trusted) await loadTrusted();
      notifications.show({
        color: action === "approve" ? "teal" : "orange",
        message:
          action === "approve"
            ? t("control.devicesApproved")
            : t("control.devicesRemoved"),
      });
      await load();
    } catch (e) {
      showError(e);
    }
  }

  // «Это я» — за устройством сидит сам суперадмин под чужой учёткой.
  async function markDevice(id: string, mine: boolean) {
    try {
      await apiFetch("/api/control/devices", {
        method: "POST",
        body: JSON.stringify({ id, action: mine ? "mine" : "notMine" }),
      });
      notifications.show({
        color: "grape",
        message: mine ? t("control.markedMine") : t("control.unmarkedMine"),
      });
      if (trusted) await loadTrusted();
      await load();
    } catch (e) {
      showError(e);
    }
  }

  async function setWatch(userId: string, on: boolean) {
    try {
      await apiFetch("/api/control/watch", {
        method: "POST",
        body: JSON.stringify({ userId, on }),
      });
      notifications.show({
        color: on ? "teal" : "gray",
        message: on ? t("control.watchAdded") : t("control.watchRemoved"),
      });
      await load();
    } catch (e) {
      showError(e);
    }
  }

  // Подпись устройства админа: своё — «Вы», чужое — имя другого админа.
  const adminLabel = (adminId: string) =>
    adminId === meId
      ? t("control.you")
      : t("control.admin", {
          name: data?.watch.everyone.find((u) => u.id === adminId)?.name ?? "?",
        });

  const adminBadge = (adminId: string | null) =>
    adminId ? (
      <Badge size="xs" variant="light" color="grape" style={{ flex: "none" }}>
        {adminLabel(adminId)}
      </Badge>
    ) : null;

  // Кнопка «Это я / Не я» у устройства. У своей же учётки она не нужна.
  const mineButton = (id: string, usedByAdminId: string | null) => (
    <Tooltip
      label={t("control.markMineHint")}
      multiline
      w={260}
      disabled={Boolean(usedByAdminId)}
    >
      <Button
        size="compact-sm"
        variant="subtle"
        color={usedByAdminId ? "gray" : "grape"}
        style={{ flex: "none" }}
        onClick={() => markDevice(id, !usedByAdminId)}
      >
        {usedByAdminId ? t("control.unmarkMine") : t("control.markMine")}
      </Button>
    </Tooltip>
  );

  // Забыть одобренный телефон — человек потом не войдёт с него, пока не
  // разрешат снова. Спрашиваем, чтобы не отрезать кого-то случайным тапом.
  function confirmForget(d: DeviceRow) {
    modals.openConfirmModal({
      title: t("control.devicesForgetTitle"),
      children: (
        <Text size="sm">{t("control.devicesForgetBody", { name: d.name })}</Text>
      ),
      labels: { confirm: t("control.devicesForget"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => deviceAction(d, "remove"),
    });
  }

  // Выключение — необратимое для сотрудников действие, поэтому спрашиваем.
  // Обратное включение подтверждения не требует: оно ничего не ломает.
  function onSwitch(next: boolean) {
    if (next) return toggleSite(true);
    modals.openConfirmModal({
      title: t("control.siteOffTitle"),
      children: <Text size="sm">{t("control.siteOffBody")}</Text>,
      labels: { confirm: t("control.siteOffConfirm"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => toggleSite(false),
    });
  }

  // Куски строки журнала — общие для таблицы (компьютер) и карточек (телефон).
  const logWhere = (l: LogRow) =>
    l.gpsLat != null && l.gpsLng != null ? (
      <>
        {/* Ссылка на карту: координаты сами по себе ничего не говорят,
            а по карте видно место. */}
        <Text
          size="xs"
          component="a"
          href={`https://www.google.com/maps?q=${l.gpsLat},${l.gpsLng}`}
          target="_blank"
          rel="noopener noreferrer"
          c="steel.7"
          fw={600}
        >
          {t("control.gps")} ±{Math.round(l.gpsAccuracy ?? 0)} m
        </Text>
        <Text size="xs" c="dimmed">
          {[l.ipCity, l.ipCountry].filter(Boolean).join(", ") || l.ip}
        </Text>
      </>
    ) : (
      <>
        <Text size="xs">
          {[l.ipCity, l.ipCountry].filter(Boolean).join(", ") || "—"}
        </Text>
        <Text size="xs" c="dimmed">
          {l.ip ?? "—"} · {t("control.byIp")}
        </Text>
      </>
    );

  const logResult = (l: LogRow) =>
    l.success ? (
      <Badge color="green" variant="light" size="sm">
        {t("control.ok")}
      </Badge>
    ) : (
      <Badge
        color="red"
        variant="light"
        size="sm"
        leftSection={<IconAlertTriangle size={11} />}
      >
        {t(`control.reason.${l.reason ?? "bad_password"}`)}
      </Badge>
    );

  if (!data) {
    return (
      <Group justify="center" py="xl">
        <Loader />
      </Group>
    );
  }

  const off = !data.siteEnabled;

  return (
    <Stack gap="lg">
      <Title order={3}>{t("control.title")}</Title>

      {/* ── Рубильник ── */}
      <Card
        withBorder
        radius="lg"
        padding="lg"
        style={{
          background: off ? "var(--mantine-color-red-0)" : "var(--mantine-color-green-0)",
          borderColor: off
            ? "var(--mantine-color-red-3)"
            : "var(--mantine-color-green-3)",
        }}
      >
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Box>
            <Text size="xs" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 1 }}>
              {t("control.siteState")}
            </Text>
            <Text fz={22} fw={700} c={off ? "red.7" : "green.7"} mt={2}>
              {off ? t("control.siteOff") : t("control.siteOn")}
            </Text>
          </Box>
          <Switch
            size="xl"
            checked={data.siteEnabled}
            disabled={busy}
            onChange={(e) => onSwitch(e.currentTarget.checked)}
            aria-label={t("control.siteState")}
          />
        </Group>
        <Text size="sm" c="dimmed" mt="sm" lh={1.5}>
          {off ? t("control.siteOffHint") : t("control.siteOnHint")}
        </Text>
      </Card>

      {/* ── Цифры ── */}
      <SimpleGrid cols={{ base: 3 }} spacing="xs">
        <Card withBorder radius="md" padding="sm">
          <Text fz={26} fw={700} c="steel.7" lh={1.1}>
            {data.counts.online}
          </Text>
          <Text size="xs" c="dimmed" lh={1.3} mt={2}>
            {t("control.nowOnline")}
          </Text>
        </Card>
        <Card withBorder radius="md" padding="sm">
          <Text fz={26} fw={700} c="steel.7" lh={1.1}>
            {data.counts.todayOk}
          </Text>
          <Text size="xs" c="dimmed" lh={1.3} mt={2}>
            {t("control.todayIn")}
          </Text>
        </Card>
        <Card withBorder radius="md" padding="sm">
          <Text fz={26} fw={700} c={data.counts.todayFail > 0 ? "red.7" : "steel.7"} lh={1.1}>
            {data.counts.todayFail}
          </Text>
          <Text size="xs" c="dimmed" lh={1.3} mt={2}>
            {t("control.todayFail")}
          </Text>
        </Card>
      </SimpleGrid>

      {/* ── Новогоднее оформление ── */}
      <Card withBorder radius="md" padding="sm">
        <Group gap="sm" wrap="nowrap">
          <IconChristmasTree size={22} color="var(--mantine-color-green-7)" style={{ flex: "none" }} />
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Text size="sm" fw={600}>{t("control.ny")}</Text>
            <Text size="xs" c="dimmed">{t(data.newYear ? "control.nyOnHint" : "control.nyOffHint")}</Text>
          </Box>
          <Switch
            size="lg"
            checked={data.newYear}
            disabled={busy}
            onChange={(e) => toggleNewYear(e.currentTarget.checked)}
            aria-label={t("control.ny")}
          />
        </Group>
      </Card>

      {/* ── Бэкап ── */}
      <Card withBorder radius="md" padding="sm">
        <Group gap="sm" wrap="nowrap">
          <IconDatabase size={20} color="var(--mantine-color-steel-6)" />
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Text size="sm" fw={600}>
              {t("control.backup")}
            </Text>
            <Text size="xs" c={data.backupStale ? "red.7" : "dimmed"}>
              {data.lastBackupAt
                ? timeAgo(data.lastBackupAt, t)
                : t("control.backupNever")}
              {data.lastBackupAt && data.backupStale && ` — ${t("control.backupStale")}`}
            </Text>
            {data.lastBackupInfo && !data.backupStale && (
              <Text size="xs" c="dimmed">
                {t("control.backupInfo", {
                  tables: data.lastBackupInfo.tables,
                  rows: data.lastBackupInfo.rows,
                  kb: data.lastBackupInfo.kb,
                })}
              </Text>
            )}
          </Box>
        </Group>
      </Card>

      {/* ── Уведомления ── */}
      {data.notify.enabled && (
        <Card withBorder radius="md" padding="sm">
          <Group gap="sm" wrap="nowrap" align="flex-start">
            <IconBell size={20} color="var(--mantine-color-steel-6)" />
            <Box style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={600}>
                {t("control.notify")}
              </Text>
              <Text
                size="xs"
                c={data.notify.gaveUp > 0 ? "red.7" : "dimmed"}
                lh={1.4}
              >
                {t("control.notifyQueue", {
                  queued: data.notify.queued,
                  gaveUp: data.notify.gaveUp,
                })}
              </Text>
              {data.notify.noTelegram.length > 0 && (
                <Text size="xs" c="orange.8" lh={1.4} mt={4}>
                  {t("control.notifyNoTelegram", {
                    n: data.notify.noTelegram.length,
                  })}
                  {": "}
                  {data.notify.noTelegram.map((p) => p.name).join(", ")}
                </Text>
              )}
              {/* Вебхук ломается молча: телеграм копит апдейты, а люди не
                  могут привязать чат. Показываем и когда всё хорошо —
                  иначе не понять, следит за ним кто-нибудь или нет. */}
              {data.notify.webhook && (
                <Text
                  size="xs"
                  c={data.notify.webhook.ok ? "dimmed" : "red.7"}
                  lh={1.4}
                  mt={4}
                >
                  {data.notify.webhook.ok
                    ? t("control.webhookOk")
                    : t("control.webhookBad", {
                        err:
                          data.notify.webhook.lastError ??
                          (data.notify.webhook.url
                            ? data.notify.webhook.url
                            : t("control.webhookNone")),
                      })}
                  {data.notify.webhook.pending > 0 &&
                    ` · ${t("control.webhookPending", {
                      n: data.notify.webhook.pending,
                    })}`}
                </Text>
              )}
            </Box>
          </Group>
        </Card>
      )}

      {/* ── Устройства ── */}
      {/* Неодобренные — это вход под чужой учёткой: красным и наверх, чтобы
          не потерялись среди остального. */}
      <Card
        withBorder
        radius="md"
        padding="sm"
        style={
          data.devices.pending.length > 0
            ? { borderColor: "var(--mantine-color-red-4)" }
            : undefined
        }
      >
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <IconDeviceMobile
            size={20}
            color={
              data.devices.pending.length > 0
                ? "var(--mantine-color-red-6)"
                : "var(--mantine-color-steel-6)"
            }
          />
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Text size="sm" fw={600}>
              {t("control.devices")}
            </Text>
            <Text
              size="xs"
              c={data.devices.pending.length > 0 ? "red.7" : "dimmed"}
            >
              {data.devices.pending.length > 0
                ? t("control.devicesPending", { n: data.devices.pending.length })
                : t("control.devicesNone")}
            </Text>

            {data.devices.pending.length > 0 && (
              <Stack gap={0} mt="xs">
                {data.devices.pending.map((d) => (
                  <Box
                    key={d.id}
                    py="xs"
                    style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}
                  >
                    <Text size="sm" fw={600}>
                      {d.name}{" "}
                      <Text span size="xs" c="dimmed">
                        ({d.login})
                      </Text>
                    </Text>
                    <Text size="xs">{deviceLine(d)}</Text>
                    <Text size="xs" c="dimmed">
                      {[
                        d.ipCity,
                        timeAgo(d.lastSeenAt, t),
                        t("control.devicesAttempts", { n: d.attempts }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Text>
                    <Group gap="xs" mt={6}>
                      <Button
                        size="xs"
                        color="teal"
                        onClick={() => deviceAction(d, "approve")}
                      >
                        {t("control.devicesApprove")}
                      </Button>
                      <Button
                        size="xs"
                        color="red"
                        variant="light"
                        onClick={() => deviceAction(d, "remove")}
                      >
                        {t("control.devicesReject")}
                      </Button>
                    </Group>
                  </Box>
                ))}
              </Stack>
            )}

            {/* Одобренных десятки, а нужны они редко — когда человек сменил
                телефон и старый надо забыть. Поэтому список не едет с каждым
                обновлением панели, а грузится по нажатию. */}
            {data.devices.trustedCount > 0 && (
              <Box mt={8}>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  loading={trustedBusy}
                  onClick={toggleTrusted}
                >
                  {t("control.devicesTrusted", { n: data.devices.trustedCount })}
                  {" · "}
                  {trusted ? t("control.devicesHide") : t("control.devicesShow")}
                </Button>
                <Stack gap={0} mt={4}>
                  {(trusted ?? []).map((d) => (
                    <Group
                      key={d.id}
                      justify="space-between"
                      wrap="nowrap"
                      py={6}
                      style={{
                        borderTop: "1px solid var(--mantine-color-gray-2)",
                      }}
                    >
                      <Box style={{ minWidth: 0 }}>
                        <Group gap={6} wrap="nowrap">
                          <Text size="xs" fw={600} truncate>
                            {d.name} ({d.login})
                          </Text>
                          {adminBadge(d.usedByAdminId)}
                        </Group>
                        <Text size="xs" c="dimmed" truncate>
                          {deviceLine(d)} · {timeAgo(d.lastSeenAt, t)}
                        </Text>
                      </Box>
                      <Group gap={4} wrap="nowrap" style={{ flex: "none" }}>
                        {mineButton(d.id, d.usedByAdminId)}
                        <Button
                          size="compact-xs"
                          color="red"
                          variant="subtle"
                          onClick={() => confirmForget(d)}
                        >
                          {t("control.devicesForget")}
                        </Button>
                      </Group>
                    </Group>
                  ))}
                </Stack>
              </Box>
            )}
          </Box>
        </Group>
      </Card>

      {/* ── Сообщать о заходе ── */}
      <Card withBorder radius="md" padding="sm">
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <IconEye size={20} color="var(--mantine-color-steel-6)" />
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Text size="sm" fw={600}>
              {t("control.watch")}
            </Text>
            <Text size="xs" c="dimmed" lh={1.4}>
              {t("control.watchHint", { n: data.watch.gapMin })}
            </Text>
            {!data.watch.meTelegram && (
              <Text size="xs" c="red.7" lh={1.4} mt={4}>
                {t("control.watchNoTelegram")}
              </Text>
            )}
            <Select
              mt="xs"
              searchable
              value={null}
              searchValue={watchSearch}
              onSearchChange={setWatchSearch}
              placeholder={t("control.watchPick")}
              nothingFoundMessage="—"
              data={data.watch.everyone
                .filter(
                  (u) => u.id !== meId && !data.watch.people.some((w) => w.id === u.id)
                )
                .map((u) => ({ value: u.id, label: u.name }))}
              onChange={(v) => {
                setWatchSearch("");
                if (v) setWatch(v, true);
              }}
            />
            {data.watch.people.length === 0 ? (
              <Text size="xs" c="dimmed" mt={6}>
                {t("control.watchNone")}
              </Text>
            ) : (
              <Group gap={6} mt="xs">
                {data.watch.people.map((w) => (
                  <Pill
                    key={w.id}
                    size="lg"
                    withRemoveButton
                    onRemove={() => setWatch(w.id, false)}
                  >
                    {w.name}
                    {w.by !== meId && w.byName
                      ? ` · ${t("control.watchOther", { name: w.byName })}`
                      : ""}
                  </Pill>
                ))}
              </Group>
            )}
          </Box>
        </Group>
      </Card>

      {/* ── Кто в сети ── */}
      <Box>
        <Group gap={8} mb="xs">
          <IconUsers size={18} color="var(--mantine-color-steel-6)" />
          <Text fw={600}>{t("control.who")}</Text>
          <Text size="xs" c="dimmed">
            {t("control.onlineMeans", { n: data.onlineMin })}
          </Text>
        </Group>

        <Card withBorder radius="md" padding={0}>
          {data.people.length === 0 ? (
            <Text size="sm" c="dimmed" p="md">
              {t("control.nobody")}
            </Text>
          ) : (
            <Stack gap={0}>
              {data.people.map((p) => (
                <Box
                  key={p.id}
                  px="md"
                  py="xs"
                  style={{ borderBottom: "1px solid var(--mantine-color-gray-2)" }}
                >
                  <Group justify="space-between" wrap="nowrap">
                    <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                      <Box
                        style={{
                          width: 9,
                          height: 9,
                          borderRadius: "50%",
                          flex: "none",
                          background: `var(--mantine-color-${STATE_COLOR[p.state]}-6)`,
                        }}
                      />
                      <Box style={{ minWidth: 0 }}>
                        <Text size="sm" fw={600} truncate>
                          {p.name}
                        </Text>
                        <Text size="xs" c="dimmed" truncate>
                          {p.role}
                          {p.seh ? ` · ${p.seh}-sex` : ""}
                        </Text>
                        {p.onlyAdmin && (
                          <Text size="xs" c="orange.8" lh={1.3}>
                            {t("control.onlyAdmin")}
                          </Text>
                        )}
                      </Box>
                    </Group>
                    <Group gap="xs" wrap="nowrap">
                      <Text size="xs" c="dimmed" ta="right" style={{ whiteSpace: "nowrap" }}>
                        {p.state === "online" ? t("control.online") : timeAgo(p.lastSeenAt, t)}
                      </Text>
                      {p.id !== meId && (
                        <Tooltip label={t("control.kick")}>
                          <Button
                            size="compact-sm"
                            color="red"
                            variant="light"
                            onClick={() => confirmKick(p)}
                            aria-label={t("control.kick")}
                          >
                            <IconLogout size={14} />
                          </Button>
                        </Tooltip>
                      )}
                    </Group>
                  </Group>

                  {/* С каких устройств человек сейчас в сети. Под одной учёткой
                      бывает и сам хозяин, и админ, который её ведёт, — по
                      устройствам их и различаем. */}
                  {p.devices.length > 0 && (
                    <Stack gap={6} mt={6} pl={17}>
                      {p.devices.map((d) => (
                        <Group key={d.id} gap={8} wrap="nowrap" align="flex-start">
                          <Box
                            mt={5}
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: "50%",
                              flex: "none",
                              background: `var(--mantine-color-${
                                d.usedByAdminId ? "gray" : STATE_COLOR[d.state]
                              }-5)`,
                            }}
                          />
                          <Box style={{ flex: 1, minWidth: 0 }}>
                            <Text size="xs" c={d.usedByAdminId ? "dimmed" : undefined} lh={1.35}>
                              {deviceLine(d)}
                            </Text>
                            <Group gap={6} wrap="wrap" style={{ rowGap: 2 }}>
                              <Text size="xs" c="dimmed">
                                {[
                                  d.ipCity,
                                  d.state === "online"
                                    ? t("control.online")
                                    : timeAgo(d.lastSeenAt, t),
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </Text>
                              {d.here && (
                                <Badge size="xs" variant="light" color="blue">
                                  {t("control.here")}
                                </Badge>
                              )}
                              {adminBadge(d.usedByAdminId)}
                            </Group>
                          </Box>
                          {p.id !== meId && mineButton(d.id, d.usedByAdminId)}
                        </Group>
                      ))}
                    </Stack>
                  )}
                </Box>
              ))}
            </Stack>
          )}
        </Card>
        {data.offlineCount > 0 && (
          <Text size="xs" c="dimmed" mt={6}>
            {t("control.othersOffline", { n: data.offlineCount })}
          </Text>
        )}
      </Box>

      {/* ── Журнал ── */}
      <Box>
        <Group gap={8} mb="xs">
          <IconDeviceMobile size={18} color="var(--mantine-color-steel-6)" />
          <Text fw={600}>{t("control.log")}</Text>
        </Group>

        <Card withBorder radius="md" padding={0}>
          {/* Телефон: карточки. Таблица в 760 px листалась вбок, и результат
              входа — ради чего журнал и смотрят — был за краем экрана. */}
          <Box hiddenFrom="sm">
            {data.logs.map((l, i) => (
              <Box
                key={l.id}
                px="sm"
                py="xs"
                style={{
                  borderTop: i ? "1px solid var(--mantine-color-gray-2)" : undefined,
                  background: l.success ? undefined : "var(--mantine-color-red-0)",
                }}
              >
                <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
                  <Box style={{ minWidth: 0 }}>
                    <Group gap={6} wrap="nowrap">
                      <Text size="sm" fw={600} truncate>
                        {l.name ?? t("control.unknown")}
                      </Text>
                      {adminBadge(l.byAdminId)}
                    </Group>
                    <Text size="xs" c="dimmed" truncate>
                      {l.loginTried} · {new Date(l.createdAt).toLocaleString()}
                    </Text>
                  </Box>
                  <Box style={{ flex: "none" }}>{logResult(l)}</Box>
                </Group>
                <Text size="xs" mt={4}>
                  {deviceLine(l)}
                </Text>
                {logWhere(l)}
              </Box>
            ))}
          </Box>

          <ScrollArea visibleFrom="sm">
            <Table striped highlightOnHover miw={760} verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>{t("control.colWho")}</Table.Th>
                  <Table.Th>{t("control.colWhen")}</Table.Th>
                  <Table.Th>{t("control.colDevice")}</Table.Th>
                  <Table.Th>{t("control.colWhere")}</Table.Th>
                  <Table.Th>{t("control.colResult")}</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {data.logs.map((l) => (
                  <Table.Tr
                    key={l.id}
                    style={
                      l.success
                        ? undefined
                        : { background: "var(--mantine-color-red-0)" }
                    }
                  >
                    <Table.Td>
                      <Group gap={6} wrap="nowrap">
                        <Text size="sm" fw={600}>
                          {l.name ?? t("control.unknown")}
                        </Text>
                        {adminBadge(l.byAdminId)}
                      </Group>
                      <Text size="xs" c="dimmed">
                        {l.loginTried}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" style={{ whiteSpace: "nowrap" }}>
                        {new Date(l.createdAt).toLocaleString()}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs">{deviceLine(l)}</Text>
                    </Table.Td>
                    <Table.Td>{logWhere(l)}</Table.Td>
                    <Table.Td>{logResult(l)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
        </Card>
      </Box>
    </Stack>
  );
}
