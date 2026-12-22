"use client";

import Link from "next/link";
import { Card, Text, Group, Box, Center, ThemeIcon, Stack } from "@mantine/core";
import { IconCircleCheck, IconArrowRight } from "@tabler/icons-react";
import { useI18n } from "./I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import { revealDelay } from "@/lib/anim";
import type { AttentionItem } from "@/lib/dashboard";

// ping — «пульс» точки: остановленный бьётся часто, просроченный реже,
// ждущий согласования стоит спокойно (globals.css, .ping-dot).
const STYLE = {
  blocked: { dot: "#dc2626", bg: "#fef2f2", border: "#fecaca", ping: "fast" },
  overdue: { dot: "#c2410c", bg: "#fff7ed", border: "#fdba74", ping: "slow" },
  deadline: { dot: "#ea580c", bg: "#fff7ed", border: "#fed7aa", ping: "slow" },
  creation: { dot: "#d97706", bg: "#fffbeb", border: "#fde68a", ping: null },
} as const;

export function AttentionPanel({ items }: { items: AttentionItem[] }) {
  const { t, lang } = useI18n();

  return (
    <Card p={{ base: "md", sm: "lg" }} h="100%">
      <Group gap="sm" mb={2}>
        <Text fw={800} size="15px">
          {t("home.attention")}
        </Text>
        {items.length > 0 && <span className="count-pop">{items.length}</span>}
      </Group>
      <Text size="xs" c="dimmed" mb="sm">
        {t("home.attention.sub")}
      </Text>

      {items.length === 0 ? (
        <Center py={40}>
          <Stack align="center" gap={8}>
            <ThemeIcon size={44} radius="xl" variant="light" color="teal">
              <IconCircleCheck size={24} />
            </ThemeIcon>
            <Text size="sm" c="dimmed">
              {t("home.attention.empty")}
            </Text>
          </Stack>
        </Center>
      ) : (
        <Stack gap={9}>
          {items.map((it, i) => {
            const s = STYLE[it.kind];
            const stageName = it.stage ? pickName(it.stage, lang) : "";
            return (
              <Box
                key={`${it.kind}-${it.wagon.id}-${it.stage?.number ?? 0}`}
                component={Link}
                href={`/dashboard/wagons/${it.wagon.id}`}
                className="reveal-slide nudge-x"
                p={11}
                style={{
                  display: "flex",
                  gap: 11,
                  alignItems: "flex-start",
                  borderRadius: 11,
                  background: s.bg,
                  border: `1px solid ${s.border}`,
                  textDecoration: "none",
                  animationDelay: revealDelay(i, 130, 650),
                }}
              >
                <Box
                  className={s.ping ? `ping-dot ping-dot--${s.ping}` : undefined}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: s.dot,
                    color: s.dot,
                    marginTop: 5,
                    flex: "none",
                  }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text fw={700} size="13px" c="#14264f">
                    {pickName(it.wagon, lang)} · №{it.wagon.number}
                  </Text>
                  <Text size="12.5px" c="#5b6478" mt={2} lh={1.45}>
                    {it.kind === "blocked" && (
                      <>
                        {t("home.att.blocked", { n: it.stage?.number ?? 0, name: stageName })}
                        {it.by && ` · ${t("home.att.by", { who: it.by })}`}
                        {it.comment && (
                          <>
                            <br />
                            «{it.comment}»
                          </>
                        )}
                      </>
                    )}
                    {it.kind === "overdue" &&
                      t("home.att.stageOverdue", { n: it.stage?.number ?? 0, name: stageName })}
                    {/* 0 — сдавать сегодня, а не «просрочка 0 дней» */}
                    {/* срок — одной «сигнальной» плашкой, чтобы глаз цеплялся сразу */}
                    {it.kind === "deadline" && (
                      <span className="signal-chip">
                        {(it.daysLeft ?? 0) < 0
                          ? t("home.att.overdueDays", { n: Math.abs(it.daysLeft ?? 0) })
                          : it.daysLeft === 0
                            ? t("home.att.dueToday")
                            : t("home.att.deadline", { n: it.daysLeft ?? 0 })}
                      </span>
                    )}
                    {it.kind === "creation" && t("home.att.creation")}
                  </Text>
                </div>
                <Group gap={3} style={{ flex: "none", paddingTop: 2 }}>
                  <Text size="11px" fw={700} c="steel.6">
                    {t("home.att.open")}
                  </Text>
                  <IconArrowRight size={12} color="var(--mantine-color-steel-6)" />
                </Group>
              </Box>
            );
          })}
        </Stack>
      )}
    </Card>
  );
}
