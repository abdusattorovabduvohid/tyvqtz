"use client";

import { useEffect, useState } from "react";
import { Button, Code, CopyButton, Group, Popover, Stack, Text, Tooltip } from "@mantine/core";
import { IconBrandTelegram, IconCheck, IconSend } from "@tabler/icons-react";
import { notifications } from "@mantine/notifications";
import { useRouter } from "next/navigation";
import { apiFetch, showError } from "@/lib/client";
import { useI18n } from "@/components/I18nProvider";

// Подключение телеграма прямо со страницы склада: раздел «Уведомления»
// сотрудникам пока не показываем (NOTIFICATIONS_UI_ENABLED), а директору
// нужна сводка по складу в телеграме. Механика та же — одноразовый код
// через /api/notifications/telegram и /start в боте.
export function TelegramLink({ linked }: { linked: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  // Человек ушёл в телеграм, нажал Start и вернулся — подтягиваем статус.
  useEffect(() => {
    if (!code || linked) return;
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [code, linked, router]);

  if (linked) {
    return (
      <Tooltip label={t("hisobot.tg.linkedHint")} withArrow multiline w={240}>
        <Group gap={6} wrap="nowrap" c="teal.7">
          <IconCheck size={15} />
          <Text size="sm" fw={500}>{t("hisobot.tg.linked")}</Text>
        </Group>
      </Tooltip>
    );
  }

  async function start() {
    setBusy(true);
    try {
      const r = await apiFetch<{ code: string; link: string | null }>("/api/notifications/telegram", {
        method: "POST",
      });
      setCode(r.code);
      setLink(r.link);
      if (r.link) window.open(r.link, "_blank");
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover opened={!!code} onChange={(o) => !o && setCode(null)} position="bottom-end" withArrow shadow="md" width={300}>
      <Popover.Target>
        <Button
          variant="default"
          leftSection={<IconBrandTelegram size={16} />}
          loading={busy}
          onClick={start}
        >
          {t("hisobot.tg.link")}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Text size="sm">{t("hisobot.tg.howto")}</Text>
          {link && (
            <Button component="a" href={link} target="_blank" size="xs" leftSection={<IconBrandTelegram size={14} />}>
              {t("notif.tgOpenBot")}
            </Button>
          )}
          <Text size="xs" c="dimmed">{t("notif.tgManual")}</Text>
          <Group gap="xs">
            <Code>/start {code}</Code>
            <CopyButton value={`/start ${code}`}>
              {({ copied, copy }) => (
                <Button size="compact-xs" variant="light" onClick={copy}>
                  {copied ? t("common.copied") : t("common.copy")}
                </Button>
              )}
            </CopyButton>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

// Сводка по последнему отчёту в телеграм — вручную, когда захочет
// суперадмин (сама она уходит, когда приходит отчёт из 1С). С
// подтверждением: сообщение получают все, включая директора. what — о чём:
// мин/макс, все товары или залежавшиеся (какой раздел открыт).
export function TelegramSend({ recipients, what }: { recipients: number; what: "check" | "all" | "idle" }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const r = await apiFetch<{ recipients: number }>("/api/hisobot/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ what }),
      });
      notifications.show({ color: "teal", message: t("hisobot.tg.sent", { n: r.recipients }) });
      setOpen(false);
    } catch (e) {
      showError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover
      opened={open}
      onChange={(o) => !busy && setOpen(o)}
      position="bottom-end"
      withArrow
      shadow="md"
      width={280}
    >
      <Popover.Target>
        <Button variant="default" leftSection={<IconSend size={16} />} onClick={() => setOpen((o) => !o)}>
          {t("hisobot.tg.send")}
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm">
          <Text size="sm">
            {recipients > 0 ? t(`hisobot.tg.confirm.${what}`, { n: recipients }) : t("hisobot.tg.sendNobody")}
          </Text>
          <Group gap="xs" justify="flex-end">
            <Button size="xs" variant="default" disabled={busy} onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              leftSection={<IconBrandTelegram size={14} />}
              loading={busy}
              disabled={recipients === 0}
              onClick={send}
            >
              {t("hisobot.tg.sendGo")}
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
