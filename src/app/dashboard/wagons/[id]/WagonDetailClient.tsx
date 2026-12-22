"use client";

import { useCallback, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Card,
  Group,
  Text,
  Badge,
  Button,
  Stack,
  Box,
  Avatar,
  ThemeIcon,
  Timeline,

  Progress,
  Alert,
  ActionIcon,
  Checkbox,
  UnstyledButton,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconArrowLeft,
  IconCheck,
  IconUsersGroup,
  IconAlertTriangle,
  IconRefresh,
  IconThumbUp,
  IconThumbDown,
  IconLock,
  IconHourglass,
  IconRotateClockwise,
  IconX,
  IconCalendar,
  IconCalendarClock,
  IconCalendarDue,
  IconCalendarEvent,
  IconChevronDown,
  IconChevronUp,
  IconSignature,
} from "@tabler/icons-react";
import { apiFetch, showError, showLoadError, errorText } from "@/lib/client";
import { ReasonModal } from "@/components/ReasonModal";
import { SignLabel } from "@/components/SignLabel";
import { useVisiblePoll } from "@/lib/use-poll";
import { revealDelay, prefersReducedMotion } from "@/lib/anim";
import type { StageAction, CreationAction } from "@/lib/api-schemas";
import { Page } from "@/components/Page";
import { useUser, useCan } from "@/components/UserContext";
import { useI18n } from "@/components/I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import {
  formatDate,
  formatDateTime,
  businessDaysUntil,
  wagonSchedule,
  splitWorksIntoDays,
} from "@/lib/format";

import type {
  WagonDetail,
  WagonDetailResponse,
} from "@/lib/wagon-detail";

const STATUS_COLOR: Record<string, string> = {
  pending: "gray",
  awaiting: "yellow",
  ready: "steel",
  blocked: "red",
  in_progress: "blue",
  overdue: "red",
  done: "teal",
};


function fio(u: { firstName: string; lastName: string; middleName: string | null }) {
  return [u.lastName, u.firstName, u.middleName].filter(Boolean).join(" ");
}

/** «Каримов Б.» — для коротких перечислений в окнах подтверждения. */
function shortFio(u: { firstName: string; lastName: string }) {
  return [u.lastName, u.firstName?.[0] && `${u.firstName[0]}.`].filter(Boolean).join(" ");
}

// Карточка приходит вместе со страницей — её собирает сервер. Дальше
// экран освежается опросом, как и раньше.
export function WagonDetailClient({
  initial,
}: {
  initial: WagonDetailResponse;
}) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const user = useUser();
  const can = useCan();
  const { t, lang } = useI18n();
  const isManager = can("wagons", "update");

  const [wagon, setWagon] = useState<WagonDetail | null>(initial.wagon);
  const [busy, setBusy] = useState<string | null>(null);
  // «Принять» после ответа сервера ещё ~0,9 с стоит зелёной с галочкой —
  // человек видит, что подпись легла, а не что кнопка просто пропала
  const [okKey, setOkKey] = useState<string | null>(null);
  const [justSigned, setJustSigned] = useState<string | null>(null);
  const clockOffset = useRef(initial.serverNow - Date.now());

  // отказ (создание вагона)
  const [creationDenyOpen, setCreationDenyOpen] = useState(false);
  const [creationDenyComment, setCreationDenyComment] = useState("");

  // отказ в приёмке дня — с обязательным комментарием
  const [rejectTarget, setRejectTarget] = useState<{
    stageId: string;
    dayIndex: number;
  } | null>(null);
  const [rejectComment, setRejectComment] = useState("");

  // Завершённые этапы свёрнуты: на длинном вагоне день, который ждёт
  // подписи, иначе оказывался в самом низу, под десятком принятых этапов.
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await apiFetch<WagonDetailResponse>(`/api/wagons/${id}`);
      clockOffset.current = r.serverNow - Date.now();
      setWagon(r.wagon);
    } catch (e) {
      showLoadError(e);
    }
  }, [id]);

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
        setJustSigned(key);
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

  async function patchCreation(
    body: CreationAction,
    key: string,
    okMsg: string
  ): Promise<boolean> {
    setBusy(key);
    try {
      await apiFetch(`/api/wagons/${id}/creation`, {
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

  // Отказ с причиной: ошибку показывает само окно (ReasonModal), а не
  // уведомление, — окно остаётся открытым, набранная причина на месте.
  async function submitCreationDeny(): Promise<string | null> {
    try {
      await apiFetch(`/api/wagons/${id}/creation`, {
        method: "PATCH",
        body: JSON.stringify({ action: "deny", comment: creationDenyComment } satisfies CreationAction),
      });
    } catch (e) {
      return errorText(e);
    }
    notifications.show({ color: "teal", message: t("wd.denied") });
    setCreationDenyOpen(false);
    setCreationDenyComment("");
    await load();
    return null;
  }

  // Сброс согласования стирает и данные согласия, и причину отказа —
  // перед этим перечисляем, что именно пропадёт.
  function confirmCreationReset() {
    if (!wagon) return;
    const approved = wagon.creationApprovers.filter((a) => a.decision === "approved");
    const denied = wagon.creationApprovers.filter((a) => a.decision === "denied");
    modals.openConfirmModal({
      title: t("wd.resetTitle"),
      children: (
        <Stack gap="xs">
          <Text size="sm">{t("wd.resetBody")}</Text>
          {approved.length > 0 && (
            <Text size="sm">
              {t("wd.resetApproved", { names: approved.map(shortFio).join(", ") })}
            </Text>
          )}
          {denied.map((d) => (
            <Text size="sm" key={d.id}>
              {t("wd.resetDenied", { name: shortFio(d), reason: d.comment || "—" })}
            </Text>
          ))}
        </Stack>
      ),
      labels: { confirm: t("wd.reset"), cancel: t("common.cancel") },
      confirmProps: { color: "orange" },
      onConfirm: () => {
        patchCreation({ action: "reset" }, "creset", t("wd.resetDone"));
      },
    });
  }

  // Снять свою подпись можно, но только через вопрос: раньше это делала
  // зелёная галочка от одного касания, и подписи слетали случайно.
  function confirmUnsign(stageId: string, dayIndex: number) {
    modals.openConfirmModal({
      title: t("wd.unsignTitle"),
      children: <Text size="sm">{t("wd.unsignBody", { n: dayIndex })}</Text>,
      labels: { confirm: t("wd.unsignConfirm"), cancel: t("wd.unsignKeep") },
      confirmProps: { color: "red" },
      onConfirm: () => {
        signOff(stageId, dayIndex, "none");
      },
    });
  }

  // приёмка / отказ / снятие подписи за один рабочий день
  async function signOff(
    stageId: string,
    dayIndex: number,
    decision: "accepted" | "rejected" | "none",
    comment?: string
  ) {
    await patch(
      stageId,
      { action: "signoff", dayIndex, decision, comment },
      `${stageId}-${dayIndex}`,
      decision === "rejected"
        ? t("wd.rejected")
        : decision === "none"
          ? t("wd.unsigned")
          : t("wd.signed"),
      decision === "accepted"
    );
  }

  // Раньше окно закрывалось и стирало причину, даже если отправка не
  // удалась (обрыв сети) — приходилось набирать заново.
  async function submitReject(): Promise<string | null> {
    if (!rejectTarget) return null;
    try {
      await apiFetch(`/api/wagon-stages/${rejectTarget.stageId}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "signoff",
          dayIndex: rejectTarget.dayIndex,
          decision: "rejected",
          comment: rejectComment,
        } satisfies StageAction),
      });
    } catch (e) {
      return errorText(e);
    }
    notifications.show({ color: "teal", message: t("wd.rejected") });
    setRejectTarget(null);
    setRejectComment("");
    await load();
    return null;
  }

  if (!wagon) return null;

  const total = wagon.stages.length;
  const done = wagon.stages.filter((s) => s.status === "done").length;
  const pct = total ? (done / total) * 100 : 0;
  const activeIndex = wagon.stages.findIndex((s) => s.status !== "done");
  const wagonBlocked = wagon.status === "blocked";

  // 1-я фаза: согласование создания
  const wagonActive = wagon.creationStatus === "approved";

  // Календарный план дат этапов: считаем от «Ish boshlanish sanasi».
  const scheduleStart = wagon.plannedStart ?? wagon.createdAt;
  const { plan: stagePlan, end: scheduleEnd } = wagonSchedule(
    scheduleStart,
    wagon.stages.map((s) => s.durationSeconds)
  );
  const deadline = wagon.plannedEnd ?? scheduleEnd;
  const myCreationIdx = wagon.creationApprovers.findIndex(
    (a) => a.id === user.id
  );
  const myCreation =
    myCreationIdx >= 0 ? wagon.creationApprovers[myCreationIdx] : undefined;
  const myCreationTurn = wagon.creationApprovers
    .slice(0, myCreationIdx)
    .every((a) => a.decision === "approved");

  // Первый день, который ждёт именно моей подписи: о нём — строка вверху
  // страницы с переходом, чтобы не искать его среди всех этапов.
  const waitingForMe = (() => {
    if (!wagonActive) return null;
    for (let i = 0; i < wagon.stages.length; i++) {
      const s = wagon.stages[i];
      const myIdx = s.assignees.findIndex((a) => a.id === user.id);
      if (s.locked || myIdx < 0) continue;
      const plan = stagePlan[i];
      const days = plan ? splitWorksIntoDays(s.works, plan.start) : [];
      const acceptedBy = (d: number, uid: string) =>
        s.signoffs.some((x) => x.dayIndex === d && x.userId === uid && x.decision === "accepted");
      const dayAccepted = (d: number) =>
        s.assignees.length > 0 && s.assignees.every((a) => acceptedBy(d, a.id));
      for (const day of days) {
        if (day.index > 1 && !dayAccepted(day.index - 1)) break;
        const myTurn = s.assignees.slice(0, myIdx).every((x) => acceptedBy(day.index, x.id));
        const mine = s.signoffs.some((x) => x.dayIndex === day.index && x.userId === user.id);
        if (myTurn && !mine) return { stageId: s.id, stage: s.number, day: day.index };
      }
    }
    return null;
  })();

  // Какие этапы рисовать: завершённые — только по кнопке.
  const doneCount = done;
  const shown = showDone ? wagon.stages : wagon.stages.filter((s) => s.status !== "done");
  const timelineActive = showDone
    ? activeIndex === -1
      ? total
      : activeIndex
    : activeIndex === -1
      ? shown.length
      : shown.indexOf(wagon.stages[activeIndex]);

  return (
    <Page>
      <Button
        variant="subtle"
        leftSection={<IconArrowLeft size={16} />}
        mb="md"
        onClick={() => router.push("/dashboard/wagons")}
      >
        {t("wd.back")}
      </Button>

      <Card mb="lg" p={{ base: "md", sm: "lg" }}>
        <Group justify="space-between" wrap="wrap" gap="md">
          {/* Имя и даты занимают всю строку, а прогресс на телефоне уходит
              под них во всю ширину. Раньше блок текста не умел сжиматься:
              длинное имя выталкивало его под иконку отдельной строкой. */}
          <Group wrap="nowrap" align="flex-start" style={{ flex: "1 1 300px", minWidth: 0 }}>
            <ThemeIcon
              size={54}
              radius="md"
              variant="light"
              color={wagonBlocked ? "red" : "steel"}
              visibleFrom="sm"
            >
              <IconUsersGroup size={28} />
            </ThemeIcon>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Group gap="xs">
                <Text fw={800} size="xl" style={{ wordBreak: "break-word" }}>
                  {pickName(wagon, lang)}
                </Text>
                {wagonBlocked && (
                  <Badge color="red" variant="filled" leftSection={<IconLock size={12} />}>
                    {t("wd.blocked")}
                  </Badge>
                )}
              </Group>
              <Text c="dimmed" size="sm">
                {t("wd.summary", {
                  number: wagon.number,
                  type: pickName(wagon.wagonType, lang),
                  n: total,
                })}
              </Text>
              <Group gap="sm" mt={6}>
                <Group gap={5}>
                  <IconCalendar size={15} color="var(--mantine-color-gray-6)" />
                  <Text size="xs" c="dimmed">
                    {t("wagons.startAt")}: {formatDate(scheduleStart)}
                  </Text>
                </Group>
                {(() => {
                  const wdLeft = businessDaysUntil(deadline);
                  const wdColor =
                    wdLeft < 0 ? "red" : wdLeft <= 5 ? "orange" : "teal";
                  return (
                    <>
                      <Group gap={5}>
                        <IconCalendarDue
                          size={15}
                          color="var(--mantine-color-gray-6)"
                        />
                        <Text size="xs" c="dimmed">
                          {t("wagons.deadlineAt")}:{" "}
                          <Text span fw={600} c={wdColor}>
                            {formatDate(deadline)}
                          </Text>
                        </Text>
                      </Group>
                      <Badge
                        variant="light"
                        color={wdColor}
                        leftSection={<IconCalendarClock size={13} />}
                      >
                        {wdLeft === 0
                          ? t("wagons.dueToday")
                          : wdLeft < 0
                            ? t("wagons.overdueDays", { n: Math.abs(wdLeft) })
                            : t("wagons.card.leftDays", { n: wdLeft })}
                      </Badge>
                    </>
                  );
                })()}
              </Group>
            </div>
          </Group>
          <Group wrap="nowrap" w={{ base: "100%", sm: "auto" }}>
            <ActionIcon variant="light" size="lg" onClick={() => load()} title={t("common.refresh")}>
              <IconRefresh size={18} />
            </ActionIcon>
            {/* на телефоне полоса тянется на всю ширину, на компьютере — 220 px */}
            <Box style={{ flex: 1 }} miw={{ base: 0, sm: 220 }}>
              <Group justify="space-between" mb={4}>
                <Text size="sm" fw={600}>
                  {t("wd.progress")}
                </Text>
                <Text size="sm" c="dimmed">
                  {done} / {total}
                </Text>
              </Group>
              <Progress value={pct} radius="xl" size="lg" color="steel" />
            </Box>
          </Group>
        </Group>
      </Card>

      {/* День ждёт моей подписи — говорим сразу и ведём к нему */}
      {waitingForMe && (
        <Alert
          mb="lg"
          color="steel"
          variant="light"
          radius="md"
          icon={<IconSignature size={20} />}
          styles={{ message: { width: "100%" } }}
        >
          <Group justify="space-between" wrap="wrap" gap="sm">
            <div style={{ minWidth: 0 }}>
              <Text fw={700} size="sm">
                {t("wd.waitingTitle")}
              </Text>
              <Text size="sm">
                {t("wd.waitingWhere", { stage: waitingForMe.stage, day: waitingForMe.day })}
              </Text>
            </div>
            <Button
              size="md"
              onClick={() =>
                document
                  .getElementById(`day-${waitingForMe.stageId}-${waitingForMe.day}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "center" })
              }
            >
              {t("wd.waitingGo")}
            </Button>
          </Group>
        </Alert>
      )}

      {/* 1-я фаза: согласование создания вагона */}
      {!wagonActive && (
        <Card mb="lg" p={{ base: "md", sm: "lg" }} style={{ borderColor: "var(--mantine-color-yellow-4)" }}>
          <Group gap="xs" mb="sm" wrap="nowrap" align="flex-start">
            <ThemeIcon
              color={wagon.creationStatus === "rejected" ? "red" : "yellow"}
              variant="light"
              radius="xl"
            >
              <IconLock size={16} />
            </ThemeIcon>
            <div style={{ minWidth: 0 }}>
              <Text fw={700}>{t("wd.approvalSheet")}</Text>
              <Text size="xs" c="dimmed">
                {t("wd.approvalSheet.sub")}
              </Text>
            </div>
          </Group>

          <Alert
            color={wagon.creationStatus === "rejected" ? "red" : "yellow"}
            variant="light"
            mb="md"
            icon={<IconAlertTriangle size={16} />}
          >
            {wagon.creationStatus === "rejected"
              ? t("wd.creationRejectedBanner")
              : t("wd.creationPendingBanner")}
          </Alert>

          <Stack gap={8}>
            {wagon.creationApprovers.map((a, idx) => (
              <Group key={a.id} justify="space-between" wrap="nowrap">
                <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                  <Text fw={700} c="dimmed" w={20} ta="center">
                    {idx + 1}
                  </Text>
                  <Avatar src={a.photo || undefined} radius="xl" size={28} color="steel">
                    {a.firstName?.[0]}
                    {a.lastName?.[0]}
                  </Avatar>
                  <div style={{ minWidth: 0 }}>
                    <Group gap={5} wrap="nowrap">
                      <Text size="13px" fw={700} c="#14264f" truncate>
                        {pickName(a.role, lang)}
                      </Text>
                      {a.seh && (
                        <Badge size="xs" variant="light" color="steel" style={{ flex: "none" }}>
                          {t("wd.sehShort", { n: a.seh })}
                        </Badge>
                      )}
                    </Group>
                    <Text size="11px" c="dimmed" truncate>
                      {fio(a)}
                      {a.id === user.id && ` · ${t("wd.you")}`}
                    </Text>
                    {a.decidedAt && (
                      <Text size="10px" c="dimmed">
                        {formatDateTime(a.decidedAt)}
                        {a.decision === "denied" && a.comment
                          ? ` · ${a.comment}`
                          : ""}
                      </Text>
                    )}
                  </div>
                </Group>
                {a.decision === "denied" ? (
                  <ThemeIcon color="red" variant="light" size={24} radius="sm">
                    <IconX size={15} />
                  </ThemeIcon>
                ) : (
                  <Checkbox
                    readOnly
                    checked={a.decision === "approved"}
                    color="teal"
                    size="sm"
                  />
                )}
              </Group>
            ))}
          </Stack>

          {/* действия текущего пользователя; на телефоне — во всю ширину */}
          <Group justify="flex-end" mt="md" gap="xs" className="actions-grow">
            {myCreation &&
              myCreation.decision === "pending" &&
              wagon.creationStatus === "pending" &&
              (myCreationTurn ? (
                <>
                  <Button
                    size="md"
                    color="teal"
                    leftSection={<IconThumbUp size={18} />}
                    loading={busy === "capprove"}
                    onClick={() =>
                      patchCreation({ action: "approve" }, "capprove", t("wd.approved"))
                    }
                  >
                    {t("wd.approve")}
                  </Button>
                  <Button
                    size="md"
                    color="red"
                    variant="outline"
                    leftSection={<IconThumbDown size={18} />}
                    onClick={() => {
                      setCreationDenyOpen(true);
                      setCreationDenyComment("");
                    }}
                  >
                    {t("wd.deny")}
                  </Button>
                </>
              ) : (
                <Badge color="gray" variant="light" leftSection={<IconHourglass size={12} />}>
                  {t("wd.waitTurn")}
                </Badge>
              ))}

            {isManager && wagon.creationStatus === "rejected" && (
              <Button
                size="md"
                color="orange"
                variant="light"
                leftSection={<IconRotateClockwise size={18} />}
                loading={busy === "creset"}
                onClick={confirmCreationReset}
              >
                {t("wd.reset")}
              </Button>
            )}
          </Group>
        </Card>
      )}

      {/* на телефоне отступы и маркеры меньше — иначе текст этапов не влезает */}
      <Card p={{ base: "xs", sm: "xl" }} style={{ opacity: wagonActive ? 1 : 0.55 }}>
        {doneCount > 0 && (
          <UnstyledButton
            onClick={() => setShowDone((v) => !v)}
            aria-expanded={showDone}
            w="100%"
            mb={shown.length > 0 ? "md" : 0}
            px="sm"
            style={{
              minHeight: 48,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              borderRadius: 10,
              background: "var(--mantine-color-teal-0)",
              border: "1px solid var(--mantine-color-teal-2)",
            }}
          >
            <Group gap={8} wrap="nowrap">
              <ThemeIcon color="teal" variant="light" size={24} radius="xl">
                <IconCheck size={14} />
              </ThemeIcon>
              <Text size="sm" fw={600} c="teal.9">
                {t("wd.doneStages", { n: doneCount })}
              </Text>
            </Group>
            <Group gap={4} wrap="nowrap" c="steel.7">
              <Text size="sm" fw={600} c="inherit">
                {showDone ? t("my.hide") : t("my.show")}
              </Text>
              {showDone ? <IconChevronUp size={16} /> : <IconChevronDown size={16} />}
            </Group>
          </UnstyledButton>
        )}
        {/* путь этапов: линия прорисовывается сверху вниз, узлы появляются
            по очереди, у готовых рисуется галочка, текущий «дышит»
            (globals.css, .stage-path) */}
        <Timeline
          active={timelineActive}
          bulletSize={28}
          lineWidth={2}
          color="steel"
          className="stage-path"
        >
          {shown.map((s, shownIdx) => {
            const stageIdx = wagon.stages.indexOf(s);
            const statusColor = STATUS_COLOR[s.status];
            const plan = stagePlan[stageIdx];
            // дни позиции с датами (8 ч = 1 день); подписи привязаны к номеру дня
            const days = plan ? splitWorksIntoDays(s.works, plan.start) : [];
            const totalDays = days.length;
            const assigneeCount = s.assignees.length;
            // подпись конкретного человека за день (с решением accepted/rejected)
            const soOf = (dayIndex: number, userId: string) =>
              s.signoffs.find(
                (x) => x.dayIndex === dayIndex && x.userId === userId
              );
            const acceptedBy = (dayIndex: number, userId: string) =>
              soOf(dayIndex, userId)?.decision === "accepted";
            const dayAccepted = (dayIndex: number) =>
              assigneeCount > 0 && s.assignees.every((a) => acceptedBy(dayIndex, a.id));
            const dayRejected = (dayIndex: number) =>
              s.signoffs.some((x) => x.dayIndex === dayIndex && x.decision === "rejected");
            const acceptedDays = days.filter((d) => dayAccepted(d.index)).length;
            // день открыт для приёмки, когда предыдущий день принят полностью
            const dayActive = (dayIndex: number) =>
              dayIndex === 1 || dayAccepted(dayIndex - 1);
            // каждый принимает только за себя; управляющий за других не ставит
            const iAmAssignee = s.assignees.some((a) => a.id === user.id);
            const canSign = wagonActive && !s.locked && iAmAssignee;

            return (
              <Timeline.Item
                key={s.id}
                style={{ "--d": revealDelay(shownIdx, 90, 900) } as React.CSSProperties}
                bullet={
                  <ThemeIcon
                    className={`stage-node${
                      s.status === "done"
                        ? " stage-node--done"
                        : s.status === "in_progress" && !s.locked
                          ? " stage-node--now"
                          : ""
                    }`}
                    radius="xl"
                    size={36}
                    color={s.locked ? "gray" : statusColor}
                    variant={s.status === "done" || s.status === "in_progress" ? "filled" : "light"}
                  >
                    {s.status === "done" ? (
                      <IconCheck size={18} />
                    ) : s.locked ? (
                      <IconLock size={16} />
                    ) : (
                      <Text fw={700} size="sm">
                        {s.number}
                      </Text>
                    )}
                  </ThemeIcon>
                }
              >
                <Card
                  withBorder
                  p={{ base: "sm", sm: "md" }}
                  radius="md"
                  className="reveal-right"
                  style={{ animationDelay: "var(--d)" }}
                >
                  {/* Шапка позиции */}
                  <Group justify="space-between" wrap="wrap" gap="xs" mb={10} align="center">
                    <Group gap="xs" style={{ minWidth: 0 }}>
                      <Text size="lg" fw={600} c="#25324d" style={{ wordBreak: "break-word" }}>
                        {t("wd.stage", { number: s.number, name: pickName(s, lang) })}
                      </Text>
                      <Badge
                        size="sm"
                        radius="sm"
                        variant="light"
                        color={s.locked ? "gray" : s.status === "blocked" ? "red" : statusColor}
                      >
                        {s.locked ? t("wd.lockedBadge") : t(`sstatus.${s.status}`)}
                      </Badge>
                    </Group>
                    {totalDays > 0 && !s.locked && (
                      <Text size="sm" fw={600} c={acceptedDays === totalDays ? "teal.7" : "dimmed"}>
                        {t("wd.daysAccepted", { a: acceptedDays, t: totalDays })}
                      </Text>
                    )}
                  </Group>

                  {/* Метка: люди и общий диапазон дат — мягкими цветами, без жирного */}
                  <Group gap={7} mb="sm" wrap="wrap">
                    {(() => {
                      const n =
                        s.works.reduce((a, w) => a + (w.workerCount ?? 0), 0) ||
                        s.workerCount ||
                        0;
                      return n ? (
                        <Text size="sm" c="dimmed">
                          {t("wd.workers", { n })}
                        </Text>
                      ) : null;
                    })()}
                    {plan && (
                      <Group gap={4} wrap="nowrap">
                        <IconCalendarEvent size={13} color="var(--mantine-color-gray-5)" />
                        <Text size="sm" c="dimmed">
                          {formatDate(plan.start)}
                          {formatDate(plan.end) !== formatDate(plan.start)
                            ? ` – ${formatDate(plan.end)}`
                            : ""}
                        </Text>
                      </Group>
                    )}
                    {s.note && (
                      <Text size="sm" c="dimmed">
                        · {s.note}
                      </Text>
                    )}
                  </Group>

                  {s.locked && (
                    <Alert color="gray" variant="light" icon={<IconLock size={15} />} p="xs">
                      <Text size="xs" c="dimmed">{t("wd.lockedHint", { n: s.number - 1 })}</Text>
                    </Alert>
                  )}

                  {s.assignees.length === 0 && !s.locked && (
                    <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={15} />} p="xs">
                      <Text size="xs">{t("wd.noAssignees")}</Text>
                    </Alert>
                  )}

                  {/* Дни: слева работы, справа приёмка ответственными по очереди */}
                  {!s.locked &&
                    days.map((day) => {
                      const accepted = dayAccepted(day.index);
                      const rejected = dayRejected(day.index);
                      const active = dayActive(day.index);
                      const acceptedCount = s.assignees.filter((a) =>
                        acceptedBy(day.index, a.id)
                      ).length;
                      const tone = rejected
                        ? { bd: "red-2", bg: "red-0", ink: "red.7" }
                        : accepted
                          ? { bd: "teal-2", bg: "teal-0", ink: "teal.7" }
                          : active
                            ? { bd: "gray-3", bg: "gray-0", ink: "steel.7" }
                            : { bd: "gray-2", bg: "gray-0", ink: "gray.6" };
                      return (
                        <Box
                          key={day.index}
                          id={`day-${s.id}-${day.index}`}
                          mt="sm"
                          className="day-box"
                          style={{
                            border: `1px solid var(--mantine-color-${tone.bd})`,
                            borderRadius: 12,
                            overflow: "hidden",
                            opacity: active || accepted || rejected ? 1 : 0.65,
                          }}
                        >
                          {/* шапка дня */}
                          <Group
                            justify="space-between"
                            wrap="nowrap"
                            px="sm"
                            py={8}
                            style={{ background: `var(--mantine-color-${tone.bg})` }}
                          >
                            <Group gap={7} wrap="nowrap">
                              <ThemeIcon
                                size={20}
                                radius="sm"
                                variant="light"
                                color={rejected ? "red" : accepted ? "teal" : "steel"}
                              >
                                {accepted ? (
                                  <IconCheck size={12} />
                                ) : rejected ? (
                                  <IconX size={12} />
                                ) : !active ? (
                                  <IconLock size={11} />
                                ) : (
                                  <IconCalendarEvent size={12} />
                                )}
                              </ThemeIcon>
                              <Text size="sm" fw={600} c={tone.ink}>
                                {t("wd.day", { n: day.index })} · {formatDate(day.date)}
                              </Text>
                            </Group>
                            <Text size="13px" fw={600} c={accepted ? "teal.7" : rejected ? "red.6" : "dimmed"}>
                              {t("wd.daySignCount", { a: acceptedCount, t: assigneeCount })}
                            </Text>
                          </Group>

                          {/* тело дня — две колонки; в узком блоке встают друг
                              под друга (.day-split в globals.css) */}
                          <div className="day-split">
                            {/* слева: работы дня (без часов) */}
                            <Box p="sm" className="day-split__main">
                              {day.portions.map((p, pi) => (
                                <Group key={pi} gap={8} wrap="nowrap" py={3} align="flex-start">
                                  <Text size="12.5px" c="gray.5" fw={600} w={14} ta="right" mt={2}>
                                    {p.work.number}
                                  </Text>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <Text size="13.5px" c="#3a465e" lh={1.45} style={{ wordBreak: "break-word" }}>
                                      {pickName(p.work, lang)}
                                    </Text>
                                    <Group gap={8} mt={3} wrap="wrap">
                                      {p.work.seh && (
                                        <Text size="11.5px" c="steel.6" fw={600}>
                                          {t("wd.sehShort", { n: p.work.seh })}
                                        </Text>
                                      )}
                                      {!!p.work.workerCount && (
                                        <Text size="11.5px" c="gray.6">
                                          {t("wd.workers", { n: p.work.workerCount })}
                                        </Text>
                                      )}
                                    </Group>
                                  </div>
                                </Group>
                              ))}
                            </Box>

                            {/* справа: приёмка по очереди */}
                            <Box
                              p="sm"
                              className="day-split__side"
                              style={{ background: "var(--mantine-color-gray-0)" }}
                            >
                              <Text size="11px" fw={600} c="gray.6" tt="uppercase" mb={8} style={{ letterSpacing: 0.5 }}>
                                {t("wd.signers")}
                              </Text>
                              <Stack gap={8}>
                                {s.assignees.map((a, ai) => {
                                  const so = soOf(day.index, a.id);
                                  const isMe = a.id === user.id;
                                  // моя очередь: все стоящие раньше уже приняли
                                  const myTurn = s.assignees
                                    .slice(0, ai)
                                    .every((x) => acceptedBy(day.index, x.id));
                                  const canActNow = canSign && isMe && active && myTurn;
                                  const busyKey = busy === `${s.id}-${day.index}`;
                                  const okNow = okKey === `${s.id}-${day.index}`;
                                  return (
                                    // Кнопки «Принять / Отказать» на узком экране уходят
                                    // строкой ниже, а не сжимают роль и ФИО до «…».
                                    <Group
                                      key={a.id}
                                      justify="space-between"
                                      wrap="wrap"
                                      gap="xs"
                                      style={{ rowGap: 6 }}
                                    >
                                      <Group gap={8} wrap="nowrap" style={{ minWidth: 0, flex: "1 1 170px" }}>
                                        <Text size="11.5px" c="gray.5" fw={600} w={12} ta="right">
                                          {ai + 1}
                                        </Text>
                                        <Avatar src={a.photo || undefined} radius="xl" size={30} color="steel">
                                          {a.firstName?.[0]}
                                          {a.lastName?.[0]}
                                        </Avatar>
                                        <div style={{ minWidth: 0 }}>
                                          <Group gap={5} wrap="nowrap">
                                            <Text size="13.5px" fw={600} c="#334063" truncate>
                                              {pickName(a.role, lang)}
                                            </Text>
                                            {a.seh && (
                                              <Text size="11.5px" c="steel.6" fw={600} style={{ flex: "none" }}>
                                                {t("wd.sehShort", { n: a.seh })}
                                              </Text>
                                            )}
                                          </Group>
                                          <Text size="12px" c="gray.6" truncate>
                                            {fio(a)}
                                            {isMe ? ` · ${t("wd.you")}` : ""}
                                          </Text>
                                          {so?.decision === "accepted" && (
                                            <Text size="11px" c="teal.6">
                                              {formatDateTime(so.signedAt)}
                                            </Text>
                                          )}
                                          {so?.decision === "rejected" && so.comment && (
                                            <Text size="11.5px" c="red.6" lh={1.35} style={{ wordBreak: "break-word" }}>
                                              «{so.comment}»
                                            </Text>
                                          )}
                                        </div>
                                      </Group>

                                      {/* состояние / действия */}
                                      {so?.decision === "accepted" ? (
                                        canActNow ? (
                                          // своя подпись подписана словами, а снять её —
                                          // отдельная кнопка с вопросом
                                          <Stack gap={2} align="flex-end" style={{ flex: "none", marginLeft: "auto" }}>
                                            <Badge
                                              color="teal"
                                              variant="light"
                                              size="lg"
                                              radius="sm"
                                              className={
                                                justSigned === `${s.id}-${day.index}` ? "pop-in" : undefined
                                              }
                                              leftSection={<IconCheck size={14} />}
                                            >
                                              {t("wd.youAccepted")}
                                            </Badge>
                                            <Button
                                              variant="subtle"
                                              color="gray"
                                              size="sm"
                                              px={6}
                                              loading={busyKey}
                                              onClick={() => confirmUnsign(s.id, day.index)}
                                            >
                                              {t("wd.unsign")}
                                            </Button>
                                          </Stack>
                                        ) : (
                                          <ThemeIcon color="teal" variant="filled" radius="xl" size={26}>
                                            <IconCheck size={15} />
                                          </ThemeIcon>
                                        )
                                      ) : so?.decision === "rejected" ? (
                                        canActNow ? (
                                          <Button
                                            size="md"
                                            variant={okNow ? "filled" : "light"}
                                            color="teal"
                                            leftSection={<IconCheck size={18} />}
                                            loading={busyKey && !okNow}
                                            className={okNow ? "btn-ok" : undefined}
                                            style={{ flex: "1 1 100%" }}
                                            onClick={() => !busy && signOff(s.id, day.index, "accepted")}
                                          >
                                            <SignLabel ok={okNow} idle={t("wd.sign")} done={t("wd.youAccepted")} />
                                          </Button>
                                        ) : (
                                          <ThemeIcon color="red" variant="light" radius="xl" size={26}>
                                            <IconX size={14} />
                                          </ThemeIcon>
                                        )
                                      ) : canActNow ? (
                                        // Крупно и с зазором: в перчатке маленькие кнопки
                                        // впритык путались — «принять» вместо «отказать».
                                        <div className="sign-buttons">
                                          <Button
                                            size="md"
                                            color="teal"
                                            leftSection={<IconCheck size={18} />}
                                            loading={busyKey && !okNow}
                                            className={okNow ? "btn-ok" : undefined}
                                            onClick={() => !busy && signOff(s.id, day.index, "accepted")}
                                          >
                                            <SignLabel ok={okNow} idle={t("wd.sign")} done={t("wd.youAccepted")} />
                                          </Button>
                                          <Button
                                            size="md"
                                            variant="outline"
                                            color="red"
                                            leftSection={<IconThumbDown size={18} />}
                                            disabled={busyKey}
                                            onClick={() => {
                                              setRejectTarget({ stageId: s.id, dayIndex: day.index });
                                              setRejectComment("");
                                            }}
                                          >
                                            {t("wd.reject")}
                                          </Button>
                                        </div>
                                      ) : isMe && active && !myTurn ? (
                                        <Text size="11px" c="gray.5" ta="right" style={{ flex: "none", maxWidth: 88, marginLeft: "auto" }}>
                                          {t("wd.waitTurn")}
                                        </Text>
                                      ) : (
                                        <Box
                                          style={{
                                            width: 22,
                                            height: 22,
                                            borderRadius: 99,
                                            border: "2px solid var(--mantine-color-gray-3)",
                                            flex: "none",
                                          }}
                                        />
                                      )}
                                    </Group>
                                  );
                                })}
                              </Stack>
                            </Box>
                          </div>
                        </Box>
                      );
                    })}

                  {/* когда позиция принята полностью */}
                  {s.status === "done" && s.finishedAt && (
                    <Group gap={6} mt="sm" wrap="nowrap">
                      <ThemeIcon color="teal" variant="light" size={20} radius="xl">
                        <IconCheck size={13} />
                      </ThemeIcon>
                      <Text size="xs" c="teal.7">
                        {t("wd.stageDone")} · {formatDate(s.finishedAt)}
                      </Text>
                    </Group>
                  )}
                </Card>
              </Timeline.Item>
            );
          })}
        </Timeline>
        {shown.length === 0 && !showDone && (
          <Text size="sm" c="dimmed" ta="center" py="sm">
            {t("wd.allDone")}
          </Text>
        )}
      </Card>

      {/* Отказ согласования создания */}
      <ReasonModal
        opened={creationDenyOpen}
        onClose={() => setCreationDenyOpen(false)}
        title={t("wd.creationTitle")}
        alert={t("wd.denyAlert")}
        label={t("wd.denyReason")}
        placeholder={t("wd.denyPlaceholder")}
        value={creationDenyComment}
        onChange={setCreationDenyComment}
        submitLabel={t("wd.deny")}
        onSubmit={submitCreationDeny}
      />

      {/* Отказ в приёмке дня — причина обязательна */}
      <ReasonModal
        opened={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title={t("wd.rejectTitle")}
        alert={t("wd.rejectAlert")}
        label={t("wd.rejectReason")}
        placeholder={t("wd.rejectPlaceholder")}
        value={rejectComment}
        onChange={setRejectComment}
        submitLabel={t("wd.reject")}
        onSubmit={submitReject}
      />
    </Page>
  );
}
