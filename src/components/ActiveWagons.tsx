"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, Text, Box, Badge, Center, Stack, ThemeIcon, Group, UnstyledButton } from "@mantine/core";
import { IconBox, IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { useI18n } from "./I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import { revealDelay } from "@/lib/anim";
import type { ActiveWagonRow } from "@/lib/dashboard";

const BAR: Record<string, string> = {
  done: "#0d9488",
  in_progress: "#2f66c9",
  pending: "#9aa3b8",
  blocked: "#dc2626",
};
const BADGE: Record<string, string> = {
  done: "teal",
  in_progress: "blue",
  pending: "gray",
  blocked: "red",
};

export function ActiveWagons({ rows }: { rows: ActiveWagonRow[] }) {
  const { t, lang } = useI18n();
  // Готовые вагоны копятся и отодвигали вниз те, что ещё в работе. Держим
  // их свёрнутыми — одной строкой «Готово (n)».
  const [showDone, setShowDone] = useState(false);
  const isDone = (r: ActiveWagonRow) => r.status === "done" && !r.creationPending;
  const doneCount = rows.filter(isDone).length;
  const shown = showDone ? rows : rows.filter((r) => !isDone(r));

  return (
    <Card p={{ base: "md", sm: "lg" }}>
      <Text fw={800} size="15px" mb={2}>
        {t("home.active")}
      </Text>
      <Text size="xs" c="dimmed" mb="xs">
        {t("home.active.sub")}
      </Text>

      {rows.length === 0 ? (
        <Center py={40}>
          <Stack align="center" gap={8}>
            <ThemeIcon size={44} radius="xl" variant="light" color="steel">
              <IconBox size={24} />
            </ThemeIcon>
            <Text size="sm" c="dimmed">
              {t("home.wagonStats.empty")}
            </Text>
          </Stack>
        </Center>
      ) : (
        <>
        <Stack gap={0}>
          {shown.map((r, i) => {
            const pct = r.total ? (r.done / r.total) * 100 : 0;
            return (
              <Box
                key={r.wagon.id}
                component={Link}
                href={`/dashboard/wagons/${r.wagon.id}`}
                className="aw-row reveal-up"
                py="sm"
                style={{
                  textDecoration: "none",
                  animationDelay: revealDelay(i),
                  borderBottom:
                    i < shown.length - 1 ? "1px solid var(--mantine-color-gray-1)" : undefined,
                }}
              >
                {/* без жёстких ширин: на телефоне статус встаёт рядом с именем,
                    полоса — своей строкой (.aw-row в globals.css) */}
                <div className="aw-row__name">
                  <Text fw={700} size="13.5px" c="#14264f" truncate>
                    {pickName(r.wagon, lang)}
                  </Text>
                  <Text size="12px" c="#5b6478" truncate>
                    №{r.wagon.number} · {pickName(r.type, lang)}
                  </Text>
                </div>

                <div className="aw-row__bar">
                  <Box
                    style={{
                      height: 8,
                      borderRadius: 999,
                      background: "var(--mantine-color-gray-2)",
                      overflow: "hidden",
                    }}
                  >
                    <div
                      className="grow-x"
                      style={{
                        height: "100%",
                        width: `${pct}%`,
                        background: BAR[r.status],
                        borderRadius: 999,
                        animationDelay: revealDelay(i),
                      }}
                    />
                  </Box>
                  <Text size="12px" c="#5b6478" mt={5} truncate>
                    {t("home.active.progress", { done: r.done, total: r.total })}
                    {r.creationPending
                      ? ` · ${t("home.active.creationPending")}`
                      : r.current
                        ? ` · ${t("home.active.current", {
                            n: r.current.number,
                            name: pickName(r.current, lang),
                          })}`
                        : ""}
                  </Text>
                </div>

                {/* хватает под самый длинный статус — «Ожидает согласования» */}
                <Group className="aw-row__badge" justify="flex-end">
                  <Badge
                    variant="light"
                    color={r.creationPending ? "yellow" : BADGE[r.status]}
                  >
                    {r.creationPending
                      ? t("wagons.awaitingCreation")
                      : t(`wstatus.${r.status}`)}
                  </Badge>
                </Group>
              </Box>
            );
          })}
        </Stack>
        {doneCount > 0 && (
          <UnstyledButton
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
            mt={4}
            style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 8 }}
          >
            {showDone ? (
              <IconChevronDown size={16} color="var(--mantine-color-gray-7)" />
            ) : (
              <IconChevronRight size={16} color="var(--mantine-color-gray-7)" />
            )}
            <Text size="sm" fw={600} c="#5b6478">
              {t("home.active.doneToggle", { n: doneCount })}
            </Text>
            <Text size="sm" fw={700} c="steel.7">
              {showDone ? t("my.hide") : t("my.show")}
            </Text>
          </UnstyledButton>
        )}
        </>
      )}
    </Card>
  );
}
