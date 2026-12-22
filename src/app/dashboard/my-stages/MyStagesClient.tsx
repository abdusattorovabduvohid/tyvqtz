"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import {
  Card,
  Group,
  Text,
  Badge,
  Button,
  Center,
  Stack,
  ThemeIcon,
  SimpleGrid,
  Box,
  Collapse,
  UnstyledButton,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconCheck,
  IconClipboardList,
  IconExternalLink,
  IconThumbUp,
  IconThumbDown,
  IconLock,
  IconHourglass,
  IconChevronRight,
  IconChevronDown,
  IconCalendarEvent,
} from "@tabler/icons-react";
import { apiFetch, showError, showLoadError, errorText } from "@/lib/client";
import { ReasonModal } from "@/components/ReasonModal";
import { useCan } from "@/components/UserContext";
import type { StageAction, CreationAction } from "@/lib/api-schemas";
import type {
  MyCreation,
  MyStage,
  MyStagesResponse,
  MyTask,
  WagonBrief,
} from "@/lib/api-types";
import { cardDelay, prefersReducedMotion } from "@/lib/anim";
import { SignLabel } from "@/components/SignLabel";
import { useVisiblePoll } from "@/lib/use-poll";
import { Page, PageHeader } from "@/components/Page";
import { useI18n } from "@/components/I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import { formatDate } from "@/lib/format";


// Данные приходят вместе со страницей — её собирает сервер. Дальше
// список освежается опросом раз в двадцать секунд, как и раньше.
/**
 * Ссылка «Открыть вагон» — крупная, 44px по высоте.
 *
 * Раньше это была кнопка-крошка «Vagon» в 22px. А у роли без права смотреть
 * вагоны она вела на страницу, которая молча отправляла на главную; теперь
 * такой роли ссылку не показываем вовсе.
 */
function WagonLink({ id }: { id: string }) {
  const { t } = useI18n();
  const can = useCan();
  if (!can("wagons", "view")) return null;
  return (
    <Button
      component={Link}
      href={`/dashboard/wagons/${id}`}
      variant="light"
      size="sm"
      h={44}
      rightSection={<IconExternalLink size={15} />}
      style={{ flex: "none" }}
    >
      {t("my.openWagon")}
    </Button>
  );
}

export function MyStagesClient({ initial }: { initial: MyStagesResponse }) {
  const { t, lang } = useI18n();
  // завершённые позиции копятся месяцами — по умолчанию свёрнуты
  const [showFinished, setShowFinished] = useState(false);
  const [tasks, setTasks] = useState<MyTask[]>(initial.tasks);
  const [mine, setMine] = useState<MyStage[]>(initial.mine);
  const [creations, setCreations] = useState<MyCreation[]>(initial.creations);
  const [busy, setBusy] = useState<string | null>(null);
  // принятый день: кнопка ~0,9 с стоит зелёной с галочкой, потом карточка уходит
  const [okKey, setOkKey] = useState<string | null>(null);

  // отказ в приёмке дня — причина обязательна
  const [rejectTask, setRejectTask] = useState<MyTask | null>(null);
  const [rejectComment, setRejectComment] = useState("");

  // отказ согласования создания вагона
  const [denyCreation, setDenyCreation] = useState<MyCreation | null>(null);
  const [cDenyComment, setCDenyComment] = useState("");

  // свёрнутые группы «в очереди»
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const load = useCallback(async () => {
    try {
      const r = await apiFetch<MyStagesResponse>("/api/my-stages");
      setTasks(r.tasks ?? []);
      setMine(r.mine ?? []);
      setCreations(r.creations ?? []);
    } catch (e) {
      showLoadError(e);
    }
  }, []);

  useVisiblePoll(load);

  async function patch(
    stageId: string,
    body: StageAction,
    key: string,
    okMsg: string,
    celebrate = false
  ) {
    setBusy(key);
    try {
      await apiFetch(`/api/wagon-stages/${stageId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      notifications.show({ color: "teal", message: okMsg });
      if (celebrate) {
        setOkKey(key);
        if (!prefersReducedMotion()) await new Promise((r) => setTimeout(r, 900));
      }
      await load();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(null);
      setOkKey(null);
    }
  }

  // приёмка дня
  function accept(task: MyTask) {
    patch(
      task.stageId,
      { action: "signoff", dayIndex: task.dayIndex, decision: "accepted" },
      `${task.stageId}-${task.dayIndex}`,
      t("wd.signed"),
      true
    );
  }
  // Ошибку отказа показывает само окно (ReasonModal): оно остаётся открытым,
  // причина на месте — отправить можно ещё раз.
  async function submitReject(): Promise<string | null> {
    if (!rejectTask) return null;
    try {
      await apiFetch(`/api/wagon-stages/${rejectTask.stageId}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "signoff",
          dayIndex: rejectTask.dayIndex,
          decision: "rejected",
          comment: rejectComment,
        } satisfies StageAction),
      });
    } catch (e) {
      return errorText(e);
    }
    notifications.show({ color: "teal", message: t("wd.rejected") });
    setRejectTask(null);
    setRejectComment("");
    await load();
    return null;
  }

  async function patchCreation(wagonId: string, body: CreationAction, key: string, okMsg: string) {
    setBusy(key);
    try {
      await apiFetch(`/api/wagons/${wagonId}/creation`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      notifications.show({ color: "teal", message: okMsg });
      await load();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(null);
    }
  }
  async function submitCreationDeny(): Promise<string | null> {
    if (!denyCreation) return null;
    try {
      await apiFetch(`/api/wagons/${denyCreation.wagonId}/creation`, {
        method: "PATCH",
        body: JSON.stringify({ action: "deny", comment: cDenyComment } satisfies CreationAction),
      });
    } catch (e) {
      return errorText(e);
    }
    notifications.show({ color: "teal", message: t("wd.denied") });
    setDenyCreation(null);
    setCDenyComment("");
    await load();
    return null;
  }

  // разделяем «мои позиции» на завершённые, в работе и в очереди
  const taskStageIds = new Set(tasks.map((x) => x.stageId));
  const doneStages = mine.filter((m) => m.status === "done");
  const pending = mine.filter((m) => m.status !== "done" && !taskStageIds.has(m.stageId));

  // «в очереди» группируем по вагону
  const groups = new Map<string, { wagon: WagonBrief; stages: MyStage[] }>();
  for (const s of pending) {
    const g = groups.get(s.wagon.id) ?? { wagon: s.wagon, stages: [] };
    g.stages.push(s);
    groups.set(s.wagon.id, g);
  }

  const nothing = tasks.length === 0 && mine.length === 0 && creations.length === 0;

  return (
    <Page>
      <PageHeader title={t("my.title")} subtitle={t("my.subtitle")} />

      {nothing ? (
        <Card>
          <Center py={60}>
            <Stack align="center">
              <ThemeIcon size={60} radius="xl" variant="light" color="steel">
                <IconClipboardList size={32} />
              </ThemeIcon>
              <Text c="dimmed">{t("my.empty")}</Text>
            </Stack>
          </Center>
        </Card>
      ) : (
        <Stack gap="xl">
          {/* ── Согласование создания вагонов ── */}
          {creations.length > 0 && (
            <div>
              <Text fw={700} mb="sm">
                {t("my.creations", { n: creations.length })}
              </Text>
              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                {creations.map((c) => (
                  <Card
                    key={c.wagonId}
                    p={{ base: "md", sm: "lg" }}
                    withBorder
                    style={{ borderLeft: "4px solid var(--mantine-color-yellow-5)" }}
                  >
                    <Group justify="space-between" mb="xs" wrap="nowrap">
                      <Badge variant="light" color="yellow" style={{ minWidth: 0 }}>
                        {t("wagons.awaitingCreation")}
                      </Badge>
                      <WagonLink id={c.wagonId} />
                    </Group>
                    <Text fw={700}>{pickName(c, lang)}</Text>
                    <Text size="xs" c="dimmed" mb="sm">
                      № {c.number} · {pickName(c.wagonType, lang)}
                    </Text>
                    <Group justify="space-between" align="center" mt="md" wrap="wrap">
                      <Text size="xs" c="dimmed">
                        {t("wd.approvals", { a: c.approval.approved, t: c.approval.total })}
                      </Text>
                      {c.myDecision === "pending" ? (
                        c.myTurn ? (
                          // на телефоне кнопки — во всю ширину карточки
                          <Group gap="sm" justify="flex-end" className="actions-grow" style={{ flex: "1 1 220px" }}>
                            <Button
                              size="md"
                              color="teal"
                              leftSection={<IconThumbUp size={18} />}
                              loading={busy === c.wagonId + "capprove"}
                              onClick={() =>
                                patchCreation(
                                  c.wagonId,
                                  { action: "approve" },
                                  c.wagonId + "capprove",
                                  t("wd.approved")
                                )
                              }
                            >
                              {t("my.approve")}
                            </Button>
                            <Button
                              size="md"
                              color="red"
                              variant="outline"
                              leftSection={<IconThumbDown size={18} />}
                              onClick={() => {
                                setDenyCreation(c);
                                setCDenyComment("");
                              }}
                            >
                              {t("my.deny")}
                            </Button>
                          </Group>
                        ) : (
                          <Badge color="gray" variant="light" leftSection={<IconHourglass size={12} />}>
                            {t("wd.waitTurn")}
                          </Badge>
                        )
                      ) : (
                        <Badge color={c.myDecision === "approved" ? "teal" : "red"} variant="light">
                          {t(`decision.${c.myDecision}`)}
                        </Badge>
                      )}
                    </Group>
                  </Card>
                ))}
              </SimpleGrid>
            </div>
          )}

          {/* ── Что ждёт лично меня: конкретные дни на приёмку ── */}
          {tasks.length === 0 ? (
            mine.length > 0 && (
              <Card
                p="md"
                withBorder
                style={{ background: "var(--mantine-color-teal-0)", borderColor: "var(--mantine-color-teal-2)" }}
              >
                <Group gap="sm" wrap="nowrap">
                  <ThemeIcon color="teal" variant="light" radius="xl" size={34}>
                    <IconCheck size={18} />
                  </ThemeIcon>
                  <div>
                    <Text fw={700} size="sm" c="teal.9">
                      {t("my.nothingForYou")}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {t("my.nothingForYou.sub", { n: pending.length })}
                    </Text>
                  </div>
                </Group>
              </Card>
            )
          ) : (
            <div>
              <Text fw={800} size="15px">
                {t("my.waitingOnYou", { n: tasks.length })}
              </Text>
              <Text size="xs" c="dimmed" mb="sm">
                {t("my.waitingOnYou.sub")}
              </Text>
              <Stack gap="md">
                {tasks.map((task, i) => (
                  <Card
                    key={`${task.stageId}-${task.dayIndex}`}
                    withBorder
                    p="md"
                    radius="md"
                    className="reveal-card"
                    style={{
                      borderLeft: "4px solid var(--mantine-color-steel-6)",
                      animationDelay: cardDelay(i),
                    }}
                  >
                    {/* вагон + позиция */}
                    <Group justify="space-between" wrap="wrap" gap="xs" mb={8}>
                      <div style={{ minWidth: 0 }}>
                        <Text size="12px" c="dimmed">
                          {pickName(task.wagon, lang)} · №{task.wagon.number}
                        </Text>
                        <Text fw={600} c="#25324d" style={{ wordBreak: "break-word" }}>
                          {t("wd.stage", {
                            number: task.stageNumber,
                            name: pickName({ nameRu: task.stageNameRu, nameUz: task.stageNameUz }, lang),
                          })}
                        </Text>
                      </div>
                      <WagonLink id={task.wagon.id} />
                    </Group>

                    {/* день + дата */}
                    <Group gap={7} wrap="nowrap" mb={8}>
                      <ThemeIcon size={22} radius="sm" variant="light" color="steel">
                        <IconCalendarEvent size={13} />
                      </ThemeIcon>
                      <Text size="sm" fw={600} c="steel.8">
                        {t("wd.day", { n: task.dayIndex })} · {formatDate(task.date)}
                      </Text>
                    </Group>

                    {/* работы этого дня (без часов) */}
                    <Box
                      p="xs"
                      mb="sm"
                      style={{ borderRadius: 8, background: "var(--mantine-color-gray-0)" }}
                    >
                      {task.works.map((w, wi) => (
                        <Group key={wi} gap={8} wrap="nowrap" py={3} align="flex-start">
                          <Text size="12.5px" c="gray.5" fw={600} w={14} ta="right" mt={2}>
                            {w.number}
                          </Text>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <Text size="13.5px" c="#3a465e" lh={1.45} style={{ wordBreak: "break-word" }}>
                              {pickName(w, lang)}
                            </Text>
                            <Group gap={8} mt={3} wrap="wrap">
                              {w.seh && (
                                <Text size="11.5px" c="steel.6" fw={600}>
                                  {t("wd.sehShort", { n: w.seh })}
                                </Text>
                              )}
                              {!!w.workerCount && (
                                <Text size="11.5px" c="gray.6">
                                  {t("wd.workers", { n: w.workerCount })}
                                </Text>
                              )}
                            </Group>
                          </div>
                        </Group>
                      ))}
                    </Box>

                    {/* приёмка: крупные кнопки с зазором 12px — в перчатке
                        маленькие впритык путались; на телефоне — пополам */}
                    <Group justify="flex-end" gap="sm" className="actions-grow">
                      <Button
                        size="md"
                        color="red"
                        variant="outline"
                        leftSection={<IconThumbDown size={18} />}
                        disabled={busy === `${task.stageId}-${task.dayIndex}`}
                        onClick={() => {
                          setRejectTask(task);
                          setRejectComment("");
                        }}
                      >
                        {t("wd.reject")}
                      </Button>
                      <Button
                        size="md"
                        color="teal"
                        leftSection={<IconCheck size={18} />}
                        loading={
                          busy === `${task.stageId}-${task.dayIndex}` &&
                          okKey !== `${task.stageId}-${task.dayIndex}`
                        }
                        className={okKey === `${task.stageId}-${task.dayIndex}` ? "btn-ok" : undefined}
                        onClick={() => !busy && accept(task)}
                      >
                        <SignLabel
                          ok={okKey === `${task.stageId}-${task.dayIndex}`}
                          idle={t("wd.sign")}
                          done={t("wd.youAccepted")}
                        />
                      </Button>
                    </Group>
                  </Card>
                ))}
              </Stack>
            </div>
          )}

          {/* ── В работе / в очереди: мои позиции без действий прямо сейчас ── */}
          {groups.size > 0 && (
            <div>
              <Text fw={700} mb="sm">
                {t("my.inProgress")}
              </Text>
              <Stack gap="md">
                {[...groups.values()].map((g) => {
                  const isOpen = opened.has(g.wagon.id);
                  return (
                    <Card key={g.wagon.id} p={{ base: "md", sm: "lg" }}>
                      <Group
                        justify="space-between"
                        wrap="nowrap"
                        pb="sm"
                        mb="sm"
                        style={{ borderBottom: "1px solid var(--mantine-color-gray-1)" }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <Text fw={800} size="15px" truncate>
                            {pickName(g.wagon, lang)} · №{g.wagon.number}
                          </Text>
                          <Text size="11.5px" c="dimmed" truncate>
                            {pickName(g.wagon.wagonType, lang)} ·{" "}
                            {t("my.wagonProgress", { done: g.wagon.done, total: g.wagon.total })}
                          </Text>
                        </div>
                        <WagonLink id={g.wagon.id} />
                      </Group>

                      <UnstyledButton onClick={() => toggle(g.wagon.id)} w="100%">
                        <Group
                          gap={8}
                          p={11}
                          style={{
                            borderRadius: 10,
                            background: "var(--mantine-color-gray-0)",
                            border: "1px dashed var(--mantine-color-gray-3)",
                          }}
                        >
                          {isOpen ? (
                            <IconChevronDown size={14} color="var(--mantine-color-gray-6)" />
                          ) : (
                            <IconChevronRight size={14} color="var(--mantine-color-gray-6)" />
                          )}
                          <Text size="xs" c="dimmed">
                            {t("my.myStagesCount", { n: g.stages.length })}
                          </Text>
                          <Text size="xs" fw={700} c="steel.6">
                            {isOpen ? t("my.hide") : t("my.show")}
                          </Text>
                        </Group>
                      </UnstyledButton>

                      <Collapse in={isOpen}>
                        <Stack gap={0} mt={4}>
                          {g.stages.map((s, i) => (
                            <Group
                              key={s.stageId}
                              wrap="nowrap"
                              gap="sm"
                              py={9}
                              align="flex-start"
                              style={{
                                borderBottom:
                                  i < g.stages.length - 1
                                    ? "1px solid var(--mantine-color-gray-1)"
                                    : undefined,
                              }}
                            >
                              <ThemeIcon
                                size={26}
                                radius="sm"
                                variant="light"
                                color={s.status === "blocked" ? "red" : s.locked ? "gray" : "steel"}
                              >
                                {s.locked ? <IconLock size={13} /> : <Text size="11px" fw={800}>{s.stageNumber}</Text>}
                              </ThemeIcon>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <Text size="13px" c="#25324d" style={{ wordBreak: "break-word" }}>
                                  {pickName({ nameRu: s.stageNameRu, nameUz: s.stageNameUz }, lang)}
                                </Text>
                                <Text size="11px" c="dimmed">
                                  {s.locked
                                    ? t("my.locked", { n: s.stageNumber - 1 })
                                    : t("my.acceptedDays", { a: s.acceptedDays, t: s.totalDays })}
                                </Text>
                              </div>
                              {s.status === "blocked" && (
                                <Badge color="red" variant="light" size="sm" style={{ flex: "none" }}>
                                  {t("sstatus.blocked")}
                                </Badge>
                              )}
                            </Group>
                          ))}
                        </Stack>
                      </Collapse>
                    </Card>
                  );
                })}
              </Stack>
            </div>
          )}

          {/* ── Завершённые мной позиции ── */}
          {doneStages.length > 0 && (
            <div>
              <UnstyledButton
                onClick={() => setShowFinished((v) => !v)}
                aria-expanded={showFinished}
                mb="sm"
                style={{ minHeight: 44, display: "flex", alignItems: "center", gap: 8 }}
              >
                {showFinished ? (
                  <IconChevronDown size={16} color="var(--mantine-color-gray-7)" />
                ) : (
                  <IconChevronRight size={16} color="var(--mantine-color-gray-7)" />
                )}
                <Text fw={700}>{t("my.finished", { n: doneStages.length })}</Text>
                <Text size="sm" fw={700} c="steel.7">
                  {showFinished ? t("my.hide") : t("my.show")}
                </Text>
              </UnstyledButton>
              <Collapse in={showFinished}>
              <SimpleGrid cols={{ base: 1, md: 2, lg: 3 }} spacing="md">
                {doneStages.map((s) => (
                  <Card
                    key={s.stageId}
                    p="md"
                    withBorder
                    style={{ borderLeft: "4px solid var(--mantine-color-teal-6)" }}
                  >
                    <Group gap="xs" wrap="nowrap" align="flex-start">
                      <ThemeIcon color="teal" variant="light" radius="xl">
                        <IconCheck size={16} />
                      </ThemeIcon>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Text size="sm" fw={600} style={{ wordBreak: "break-word" }}>
                          {t("wd.stage", {
                            number: s.stageNumber,
                            name: pickName({ nameRu: s.stageNameRu, nameUz: s.stageNameUz }, lang),
                          })}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {pickName(s.wagon, lang)} · № {s.wagon.number}
                        </Text>
                        <Text size="xs" c="teal.8" mt={4}>
                          {t("wd.stageDone")}
                        </Text>
                      </div>
                    </Group>
                  </Card>
                ))}
              </SimpleGrid>
              </Collapse>
            </div>
          )}
        </Stack>
      )}

      {/* Отказ в приёмке дня — причина обязательна */}
      <ReasonModal
        opened={!!rejectTask}
        onClose={() => setRejectTask(null)}
        title={t("wd.rejectTitle")}
        alert={t("wd.rejectAlert")}
        label={t("wd.rejectReason")}
        placeholder={t("wd.rejectPlaceholder")}
        value={rejectComment}
        onChange={setRejectComment}
        submitLabel={t("wd.reject")}
        onSubmit={submitReject}
      />

      {/* Отказ согласования создания */}
      <ReasonModal
        opened={!!denyCreation}
        onClose={() => setDenyCreation(null)}
        title={t("wd.creationTitle")}
        alert={t("wd.denyAlert")}
        label={t("wd.denyReason")}
        placeholder={t("wd.denyPlaceholder")}
        value={cDenyComment}
        onChange={setCDenyComment}
        submitLabel={t("my.deny")}
        onSubmit={submitCreationDeny}
      />
    </Page>
  );
}
