"use client";

import Link from "next/link";
import { Button, Card, Group, Text, ThemeIcon } from "@mantine/core";
import { IconArrowRight, IconSignature } from "@tabler/icons-react";
import type { PendingCounts } from "@/lib/pending";
import { useI18n } from "./I18nProvider";

/**
 * Строка «ждут вашей подписи» на главной.
 *
 * Главная показывала общую картину завода, а дела самого человека прятались
 * в «Моих этапах» и фотоотчётах — заходил, ничего не видел, уходил.
 */
export function PendingBanner({ counts }: { counts: PendingCounts }) {
  const { t } = useI18n();
  const total = counts.stages + counts.photos;
  if (total === 0) return null;

  return (
    <Card
      p="md"
      mb="md"
      style={{ background: "#eef4ff", border: "1px solid #c5d8fb" }}
    >
      <Group justify="space-between" gap="sm">
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          <ThemeIcon size={40} radius="xl" color="steel" variant="filled" style={{ flex: "none" }}>
            <IconSignature size={22} />
          </ThemeIcon>
          <Text fw={800} size="15px" c="#122c5c">
            {t("pending.title", { n: total })}
          </Text>
        </Group>
        <Group gap="xs" className="actions-grow">
          {counts.stages > 0 && (
            <Button
              component={Link}
              href="/dashboard/my-stages"
              h={44}
              rightSection={<IconArrowRight size={16} />}
            >
              {t("pending.stages", { n: counts.stages })}
            </Button>
          )}
          {counts.photos > 0 && (
            <Button
              component={Link}
              href="/dashboard/photo-reports"
              h={44}
              variant={counts.stages > 0 ? "light" : "filled"}
              rightSection={<IconArrowRight size={16} />}
            >
              {t("pending.photos", { n: counts.photos })}
            </Button>
          )}
        </Group>
      </Group>
    </Card>
  );
}
