"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Group, Modal, Stack, Text, Textarea } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useI18n } from "./I18nProvider";
import { useGuardedClose } from "./useGuardedClose";

export const MIN_REASON = 3;

/**
 * Окно «отказать с причиной» — одно на весь сайт.
 *
 * Раньше таких окон было пять, и вели они себя по-разному: в одном кнопка
 * молча серела до трёх символов, в другом была активна и сервер отвечал
 * по-русски «от 3 символов»; при обрыве сети одно закрывалось и стирало
 * набранную причину. Теперь везде одинаково: под полем видно, сколько
 * символов нужно, кнопка оживает, когда причины хватает, а ошибка отправки
 * показывается здесь же — окно остаётся открытым, текст на месте.
 *
 * onSubmit возвращает null при успехе (закрывает окно вызывающий) или текст
 * ошибки, который покажем под полем.
 */
export function ReasonModal({
  opened,
  onClose,
  title,
  alert,
  label,
  placeholder,
  value,
  onChange,
  submitLabel,
  onSubmit,
}: {
  opened: boolean;
  onClose: () => void;
  title: string;
  alert: React.ReactNode;
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (v: string) => void;
  submitLabel: string;
  onSubmit: () => Promise<string | null>;
}) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (opened) setError(null);
  }, [opened]);

  const n = value.trim().length;
  const enough = n >= MIN_REASON;
  const close = useGuardedClose(() => value.trim().length > 0, onClose);

  async function submit() {
    if (!enough || saving) return;
    setSaving(true);
    setError(null);
    const err = await onSubmit();
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <Modal opened={opened} onClose={close} title={title} radius="md" closeOnClickOutside={false}>
      <Stack>
        <Alert color="red" variant="light" icon={<IconAlertTriangle size={16} />} p="sm">
          <Text size="sm">{alert}</Text>
        </Alert>
        <div>
          <Textarea
            label={label}
            placeholder={placeholder}
            minRows={3}
            autosize
            withAsterisk={!!label}
            value={value}
            data-autofocus
            onChange={(e) => {
              onChange(e.currentTarget.value);
              setError(null);
            }}
          />
          <Group justify="space-between" mt={4} gap="xs" wrap="nowrap">
            <Text size="xs" c={enough ? "teal.8" : "gray.7"}>
              {t("reason.min", { n: MIN_REASON })}
            </Text>
            {!enough && (
              <Text size="xs" c="gray.7" style={{ fontVariantNumeric: "tabular-nums" }}>
                {n}/{MIN_REASON}
              </Text>
            )}
          </Group>
        </div>
        {error && (
          <Alert color="red" variant="light" p="xs">
            <Text size="sm">{t("reason.failed", { error })}</Text>
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={close} disabled={saving}>
            {t("common.cancel")}
          </Button>
          <Button color="red" onClick={submit} loading={saving} disabled={!enough}>
            {error ? t("reason.retry") : submitLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
