"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Box, Group, Text } from "@mantine/core";
import { IconWifiOff } from "@tabler/icons-react";
import { apiFetch, getNet, subscribeNet } from "@/lib/client";
import { useI18n } from "./I18nProvider";

const PING_MS = 15_000;
// Снимок для сервера — один и тот же объект: React сравнивает снимки по
// ссылке, и новый объект на каждый вызов давал предупреждение о цикле.
const SERVER_NET: ReturnType<typeof getNet> = { offline: false, since: null };
const SERVER = () => SERVER_NET;

// Плашка «нет интернета» над содержимым страницы.
//
// Вместо стопки красных «Failed to fetch» от каждого опроса — одна строка:
// что связи нет и на какой момент данные на экране. Пока плашка видна, сама
// проверяет связь раз в 15 секунд (на страницах без опроса иначе висела бы
// до первого клика) и прячется, как только сервер ответил.
export function NetworkBanner() {
  const { t } = useI18n();
  const net = useSyncExternalStore(subscribeNet, getNet, SERVER);

  useEffect(() => {
    if (!net.offline) return;
    const ping = () => {
      apiFetch("/api/auth/me").catch(() => {});
    };
    const id = setInterval(ping, PING_MS);
    window.addEventListener("online", ping);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", ping);
    };
  }, [net.offline]);

  if (!net.offline) return null;

  const time = net.since
    ? new Date(net.since).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
    : null;

  return (
    <Box
      role="status"
      px="md"
      py={10}
      style={{
        maxWidth: 1200,
        margin: "0 auto var(--mantine-spacing-md)",
        borderRadius: 12,
        background: "#fff9db",
        border: "1px solid #ffe066",
        color: "#5c4813",
      }}
    >
      <Group gap={10} wrap="nowrap" align="flex-start">
        <IconWifiOff size={18} style={{ flex: "none", marginTop: 2 }} />
        <Text size="sm" fw={500} c="inherit">
          {time ? t("net.offlineSince", { time }) : t("net.offline")}
        </Text>
      </Group>
    </Box>
  );
}
