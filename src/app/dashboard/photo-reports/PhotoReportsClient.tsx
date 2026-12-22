"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ActionIcon,
  Alert,
  Autocomplete,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Menu,
  Modal,
  Progress,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  TextInput,
  ThemeIcon,
  UnstyledButton,
} from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconBrandTelegram,
  IconCamera,
  IconCheck,
  IconDatabase,
  IconDots,
  IconFileText,
  IconHourglass,
  IconPhotoOff,
  IconSearch,
  IconThumbDown,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { apiFetch, showError, showLoadError, errorText } from "@/lib/client";
import { ReasonModal } from "@/components/ReasonModal";
import { formatDateTimeWeekday } from "@/lib/format";
import { pickName } from "@/lib/i18n/translations";
import { useVisiblePoll } from "@/lib/use-poll";
import {
  isValidWagonNumber,
  normalizeWagonNumber,
  PHOTO_STATUS_COLOR,
  type PhotoCaps,
  type PhotoListResponse,
  type PhotoPerson,
  type PhotoReportDTO,
  type PhotoStep,
} from "@/lib/photo-common";
import { Page, PageHeader } from "@/components/Page";
import { CameraCapture } from "@/components/CameraCapture";
import { useI18n } from "@/components/I18nProvider";

export type PhotoTab = "new" | "mine" | "wait" | "all";

const LIST_LIMIT = 60; // столько отдаёт сервер (lib/photo-reports.ts)

/** Сводка хранилища — только суперадмину (lib/photo-reports.ts: storageSummary). */
export interface PhotoStorageInfo {
  used: number;
  quota: number;
  archive: boolean;
  unarchived: number;
}

export function PhotoReportsClient({
  caps,
  initialTab,
  initialReports,
  initialWait,
  suggestions,
  storageReady,
  me,
  storage,
}: {
  caps: PhotoCaps;
  initialTab: PhotoTab;
  initialReports: PhotoReportDTO[];
  initialWait: number;
  suggestions: string[];
  storageReady: boolean;
  me: string;
  storage: PhotoStorageInfo | null;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<PhotoTab>(initialTab);
  const [reports, setReports] = useState(initialReports);
  const [wait, setWait] = useState(initialWait);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState("");
  const [dq] = useDebouncedValue(q, 300);

  const [number, setNumber] = useState("");
  const [camera, setCamera] = useState(false);

  const [busy, setBusy] = useState<string | null>(null);
  const [rejectFor, setRejectFor] = useState<PhotoReportDTO | null>(null);
  const [reason, setReason] = useState("");
  const [big, setBig] = useState<PhotoReportDTO | null>(null);
  // подпись — только после того, как снимок открыт целиком: по миниатюре
  // 320px не разглядеть, что именно сфотографировано
  const [signFor, setSignFor] = useState<PhotoReportDTO | null>(null);

  // Ответы могут прийти не по порядку (переключили вкладку, пока грузилась
  // прошлая) — берём только последний запрос.
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (tab === "new") return;
    const id = ++seq.current;
    try {
      const qs = new URLSearchParams({ scope: tab, q: tab === "all" ? dq : "" });
      const r = await apiFetch<PhotoListResponse>(`/api/photo-reports?${qs}`);
      if (id !== seq.current) return;
      setReports(r.reports);
      setWait(r.waitCount);
    } catch (e) {
      if (id === seq.current) showLoadError(e);
    }
  }, [tab, dq]);

  // первая отрисовка уже с данными с сервера — грузим только при смене
  // вкладки или поиска
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  useVisiblePoll(load);

  function switchTab(v: string | null) {
    if (!v || v === tab) return;
    setReports([]);
    setTab(v as PhotoTab);
  }

  async function sign(r: PhotoReportDTO, decision: "accepted" | "rejected", comment?: string) {
    if (r.status !== "master" && r.status !== "otk") return false;
    setBusy(r.id);
    try {
      await apiFetch(`/api/photo-reports/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ step: r.status satisfies PhotoStep, decision, comment }),
      });
      notifications.show({
        color: decision === "accepted" ? "teal" : "red",
        message: decision === "accepted" ? t("photo.signed") : t("photo.rejectedMsg"),
      });
      await load();
      return true;
    } catch (e) {
      showError(e);
      await load(); // скорее всего, шаг уже подписал кто-то другой — покажем свежее
      return false;
    } finally {
      setBusy(null);
    }
  }

  // Ошибку показывает само окно отказа — причина не теряется.
  async function submitReject(): Promise<string | null> {
    const r = rejectFor;
    if (!r || (r.status !== "master" && r.status !== "otk")) return null;
    try {
      await apiFetch(`/api/photo-reports/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ step: r.status satisfies PhotoStep, decision: "rejected", comment: reason }),
      });
    } catch (e) {
      void load(); // шаг мог уже подписать кто-то другой — карточка обновится
      return errorText(e);
    }
    notifications.show({ color: "red", message: t("photo.rejectedMsg") });
    setRejectFor(null);
    setReason("");
    await load();
    return null;
  }

  async function confirmSign() {
    if (!signFor) return;
    const ok = await sign(signFor, "accepted");
    if (ok) setSignFor(null);
  }

  function askDelete(r: PhotoReportDTO) {
    modals.openConfirmModal({
      title: t("photo.deleteTitle"),
      children: <Text size="sm">{t("photo.deleteBody", { n: r.wagonNumber })}</Text>,
      labels: { confirm: t("common.delete"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await apiFetch(`/api/photo-reports/${r.id}`, { method: "DELETE" });
          notifications.show({ color: "teal", message: t("photo.deleted") });
          await load();
        } catch (e) {
          showError(e);
        }
      },
    });
  }

  const tabs: { value: PhotoTab; label: string }[] = [
    ...(caps.create ? [{ value: "new" as const, label: t("photo.tabNew") }] : []),
    ...(caps.master || caps.otk ? [{ value: "wait" as const, label: t("photo.tabWait", { n: wait }) }] : []),
    ...(caps.create ? [{ value: "mine" as const, label: t("photo.tabMine") }] : []),
    ...(caps.view ? [{ value: "all" as const, label: t("photo.tabAll") }] : []),
  ];

  return (
    <Page>
      <PageHeader title={t("photo.title")} subtitle={t("photo.subtitle")} />

      {storage && <StoragePanel s={storage} />}

      {tabs.length > 1 && (
        <Tabs value={tab} onChange={switchTab} variant="pills" radius="md" mb="md">
          <Tabs.List>
            {tabs.map((x) => (
              <Tabs.Tab key={x.value} value={x.value} fw={700}>
                {x.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
      )}

      {tab === "new" ? (
        <Card p={{ base: "md", sm: "lg" }} maw={560}>
          {!storageReady && (
            <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={16} />} mb="md">
              {t("photo.storageOff")}
            </Alert>
          )}
          {camera ? (
            <CameraCapture
              wagonNumber={normalizeWagonNumber(number)}
              author={me}
              onCancel={() => setCamera(false)}
              onSent={() => {
                setCamera(false);
                setNumber("");
                notifications.show({ color: "teal", message: t("photo.sent") });
                switchTab("mine");
              }}
            />
          ) : (
            <Stack gap="sm">
              <Autocomplete
                label={t("photo.wagonNumber")}
                placeholder="00465"
                data={suggestions}
                limit={8}
                value={number}
                onChange={setNumber}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                size="lg"
                styles={{ input: { fontWeight: 800, letterSpacing: 1 } }}
              />
              <Text size="sm" c="dimmed">
                {t("photo.numberHint")}
              </Text>
              <Button
                size="md"
                leftSection={<IconCamera size={18} />}
                disabled={!isValidWagonNumber(number) || !storageReady}
                onClick={() => setCamera(true)}
              >
                {t("photo.openCamera")}
              </Button>
              <Text size="xs" c="dimmed">
                {t("photo.noGallery")}
              </Text>
            </Stack>
          )}
        </Card>
      ) : (
        <Stack gap="md">
          {tab === "all" && (
            <TextInput
              value={q}
              onChange={(e) => setQ(e.currentTarget.value)}
              placeholder={t("photo.search")}
              aria-label={t("photo.search")}
              leftSection={<IconSearch size={16} />}
              maw={420}
            />
          )}

          {loading && reports.length === 0 ? (
            <Center py={60}>
              <Loader />
            </Center>
          ) : reports.length === 0 ? (
            <Card>
              <Center py={48}>
                <Text c="dimmed">{tab === "wait" ? t("photo.emptyWait") : t("photo.empty")}</Text>
              </Center>
            </Card>
          ) : (
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="lg">
              {reports.map((r) => (
                <ReportCard
                  key={r.id}
                  r={r}
                  busy={busy === r.id}
                  canDelete={caps.del}
                  onOpen={() => setBig(r)}
                  onSign={() => setSignFor(r)}
                  onReject={() => {
                    setRejectFor(r);
                    setReason("");
                  }}
                  onDelete={() => askDelete(r)}
                />
              ))}
            </SimpleGrid>
          )}

          {reports.length >= LIST_LIMIT && (
            <Text size="sm" c="dimmed" ta="center">
              {t("photo.limitNote", { n: LIST_LIMIT })}
            </Text>
          )}
        </Stack>
      )}

      {/* Подпись: сначала снимок целиком, потом кнопка */}
      <Modal
        opened={!!signFor}
        onClose={() => setSignFor(null)}
        size="xl"
        radius="md"
        title={signFor ? `№ ${signFor.wagonNumber}` : ""}
      >
        {signFor && (
          <Stack gap="md">
            {signFor.photoUrl || signFor.thumbUrl ? (
              <Box style={{ background: "#000", borderRadius: 10, overflow: "hidden" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={signFor.photoUrl || signFor.thumbUrl || ""}
                  alt={`№ ${signFor.wagonNumber}`}
                  style={{ display: "block", width: "100%", maxHeight: "62vh", objectFit: "contain" }}
                />
              </Box>
            ) : (
              <Text c="dimmed">{signFor.removed ? t("photo.removed") : t("photo.noImage")}</Text>
            )}
            <Text size="sm" c="#5b6478">
              {t("photo.signConfirmHint", {
                step: signFor.status === "otk" ? t("photo.stepOtk") : t("photo.stepMaster"),
              })}
            </Text>
            <div className="sign-buttons">
              <Button
                size="md"
                color="red"
                variant="outline"
                leftSection={<IconThumbDown size={18} />}
                disabled={busy === signFor.id}
                onClick={() => {
                  setRejectFor(signFor);
                  setReason("");
                  setSignFor(null);
                }}
              >
                {t("photo.reject")}
              </Button>
              <Button
                size="md"
                color="teal"
                leftSection={<IconCheck size={18} />}
                loading={busy === signFor.id}
                onClick={confirmSign}
              >
                {t("photo.signConfirm")}
              </Button>
            </div>
          </Stack>
        )}
      </Modal>

      {/* Отказ — причина обязательна */}
      <ReasonModal
        opened={!!rejectFor}
        onClose={() => setRejectFor(null)}
        title={t("photo.rejectTitle")}
        alert={`№ ${rejectFor?.wagonNumber ?? ""}. ${t("photo.rejectHint")}`}
        placeholder={t("photo.rejectPlaceholder")}
        value={reason}
        onChange={setReason}
        submitLabel={t("photo.reject")}
        onSubmit={submitReject}
      />

      {/* Снимок целиком */}
      <Modal
        opened={!!big}
        onClose={() => setBig(null)}
        size="xl"
        title={big ? `№ ${big.wagonNumber}` : ""}
        radius="md"
      >
        {big?.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={big.photoUrl} alt={`№ ${big.wagonNumber}`} style={{ display: "block", width: "100%", borderRadius: 10 }} />
        ) : (
          <Text c="dimmed">{big?.removed ? t("photo.removed") : t("photo.noImage")}</Text>
        )}
        {big && (
          <Group mt="sm" gap="xs">
            <Button component={Link} href={`/dashboard/photo-reports/${big.id}`} variant="light" leftSection={<IconFileText size={16} />}>
              {t("photo.act")}
            </Button>
            {big.archiveUrl && (
              <Button
                component="a"
                href={big.archiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="subtle"
                color="gray"
                leftSection={<IconBrandTelegram size={16} />}
              >
                {t("photo.openArchive")}
              </Button>
            )}
          </Group>
        )}
      </Modal>
    </Page>
  );
}

/** Место в хранилище и состояние телеграм-архива — видит только суперадмин. */
function StoragePanel({ s }: { s: PhotoStorageInfo }) {
  const { t } = useI18n();
  const mb = (b: number) => Math.round(b / 1024 / 1024);
  const pct = Math.min(100, Math.round((s.used / s.quota) * 100));
  return (
    <Card p="md" mb="md" maw={560}>
      <Group justify="space-between" gap="xs" mb={6}>
        <Group gap={6}>
          <IconDatabase size={16} color="var(--mantine-color-gray-6)" />
          <Text fw={700} size="sm">
            {t("photo.storageTitle")}
          </Text>
        </Group>
        <Text size="sm" c="dimmed" style={{ fontVariantNumeric: "tabular-nums" }}>
          {t("photo.storageUsed", { used: mb(s.used), quota: mb(s.quota) })}
        </Text>
      </Group>
      <Progress value={pct} color={pct >= 85 ? "red" : pct >= 70 ? "yellow" : "teal"} size="sm" radius="xl" />
      <Group gap={6} mt="sm">
        <IconBrandTelegram size={16} color={s.archive ? "var(--mantine-color-teal-6)" : "var(--mantine-color-red-6)"} />
        <Text size="sm" c={s.archive ? undefined : "red.7"}>
          {s.archive ? t("photo.archiveOn") : t("photo.archiveOff")}
        </Text>
      </Group>
      {s.unarchived > 0 && (
        <Text size="sm" c="dimmed" mt={4}>
          {t("photo.unarchived", { n: s.unarchived })}
        </Text>
      )}
      <Text size="xs" c="dimmed" mt={6}>
        {t("photo.storageHint")}
      </Text>
    </Card>
  );
}

/** Кружок шага: снимок / подписал / отказал / ждёт / ещё не дошло. */
function StepMark({ kind }: { kind: "photo" | "ok" | "no" | "wait" | "idle" }) {
  if (kind === "idle") {
    return (
      <Box
        style={{ width: 24, height: 24, borderRadius: 99, border: "2px dashed var(--mantine-color-gray-4)" }}
      />
    );
  }
  const map = {
    photo: { color: "steel", variant: "filled", icon: <IconCamera size={14} /> },
    ok: { color: "teal", variant: "filled", icon: <IconCheck size={14} stroke={3} /> },
    no: { color: "red", variant: "filled", icon: <IconX size={14} stroke={3} /> },
    wait: { color: "yellow", variant: "light", icon: <IconHourglass size={14} /> },
  } as const;
  const m = map[kind];
  return (
    <ThemeIcon size={24} radius="xl" color={m.color} variant={m.variant}>
      {m.icon}
    </ThemeIcon>
  );
}

function ReportCard({
  r,
  busy,
  canDelete,
  onOpen,
  onSign,
  onReject,
  onDelete,
}: {
  r: PhotoReportDTO;
  busy: boolean;
  canDelete: boolean;
  onOpen: () => void;
  onSign: () => void;
  onReject: () => void;
  onDelete: () => void;
}) {
  const { t, lang } = useI18n();

  const who = (p: PhotoPerson) => {
    const role = pickName({ nameUz: p.roleUz, nameRu: p.roleRu }, lang);
    return p.seh ? `${role} · ${t("wd.sehShort", { n: p.seh })}` : role;
  };

  type Row = {
    key: string;
    label: string;
    mark: "photo" | "ok" | "no" | "wait" | "idle";
    person?: PhotoPerson;
    at?: string;
    note?: string;
  };
  const rows: Row[] = [
    { key: "photo", label: t("photo.stepPhoto"), mark: "photo", person: r.by, at: r.createdAt },
    ...(["master", "otk"] as const).map((step): Row => {
      const label = step === "master" ? t("photo.stepMaster") : t("photo.stepOtk");
      const s = r.signs.find((x) => x.step === step);
      if (s) return { key: step, label, mark: s.decision === "accepted" ? "ok" : "no", person: s.by, at: s.signedAt };
      if (r.status === step) return { key: step, label, mark: "wait", note: t("photo.waiting") };
      return {
        key: step,
        label,
        mark: "idle",
        note: r.status === "rejected" ? t("photo.closed") : t("photo.afterMaster"),
      };
    }),
  ];
  const rejected = r.signs.find((s) => s.decision === "rejected");

  return (
    <Card p={0} style={{ overflow: "hidden", display: "flex", flexDirection: "column" }}>
      {r.thumbUrl ? (
        <UnstyledButton onClick={onOpen} aria-label={`№ ${r.wagonNumber}`} style={{ display: "block", background: "#000" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={r.thumbUrl}
            alt=""
            loading="lazy"
            style={{ display: "block", width: "100%", aspectRatio: "4 / 3", objectFit: "contain" }}
          />
        </UnstyledButton>
      ) : (
        <Center style={{ aspectRatio: "4 / 3", background: "var(--mantine-color-gray-1)" }} p="md">
          <Stack align="center" gap={6}>
            <IconPhotoOff size={28} color="var(--mantine-color-gray-5)" />
            <Text size="xs" c="dimmed" ta="center">
              {r.removed ? t("photo.removed") : t("photo.noImage")}
            </Text>
          </Stack>
        </Center>
      )}

      <Box p="md" style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <Group justify="space-between" wrap="nowrap" gap="xs">
          <Text fw={800} size="20px" c="#0f1e3d" style={{ wordBreak: "break-all" }}>
            № {r.wagonNumber}
          </Text>
          <Group gap={4} wrap="nowrap" style={{ flex: "none" }}>
            <Badge color={PHOTO_STATUS_COLOR[r.status]} variant="light">
              {t(`photo.status.${r.status}`)}
            </Badge>
            {canDelete && (
              <Menu position="bottom-end" shadow="md">
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" aria-label="…">
                    <IconDots size={18} />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item color="red" leftSection={<IconTrash size={16} />} onClick={onDelete}>
                    {t("common.delete")}
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            )}
          </Group>
        </Group>

        {/* цепочка подписей: кто, когда, в какой день недели */}
        <Stack gap={0} mt="sm">
          {rows.map((x, i) => (
            <Group key={x.key} gap={10} wrap="nowrap" align="flex-start" py={6} pos="relative">
              <Box style={{ flex: "none", position: "relative" }}>
                <StepMark kind={x.mark} />
                {i < rows.length - 1 && (
                  <Box
                    style={{
                      position: "absolute",
                      left: 11,
                      top: 28,
                      width: 2,
                      height: "calc(100% + 4px)",
                      background: "var(--mantine-color-gray-2)",
                    }}
                  />
                )}
              </Box>
              <div style={{ minWidth: 0, flex: 1 }}>
                <Text size="13.5px" lh={1.35} c="#0f1e3d">
                  <Text span fw={800}>
                    {x.label}
                  </Text>
                  {x.person && ` · ${x.person.name}`}
                </Text>
                {x.person ? (
                  <>
                    <Text size="12px" c="dimmed" lh={1.35}>
                      {who(x.person)}
                    </Text>
                    <Text size="12px" fw={600} c="#3a465e" lh={1.35} style={{ fontVariantNumeric: "tabular-nums" }}>
                      {formatDateTimeWeekday(x.at!, lang)}
                    </Text>
                  </>
                ) : (
                  <Text size="12px" c="dimmed" lh={1.35}>
                    {x.note}
                  </Text>
                )}
              </div>
            </Group>
          ))}
        </Stack>

        {rejected?.comment && (
          <Text size="13px" c="red.7" mt="xs" p="xs" style={{ borderRadius: 8, background: "var(--mantine-color-red-0)" }}>
            {t("photo.reason", { text: rejected.comment })}
          </Text>
        )}

        <Box style={{ flex: 1 }} />

        <Group mt="sm" gap={4}>
          <Button
            component={Link}
            href={`/dashboard/photo-reports/${r.id}`}
            variant="subtle"
            size="compact-sm"
            leftSection={<IconFileText size={15} />}
          >
            {t("photo.act")}
          </Button>
          {r.archiveUrl && (
            <Button
              component="a"
              href={r.archiveUrl}
              target="_blank"
              rel="noopener noreferrer"
              variant="subtle"
              color="gray"
              size="compact-sm"
              leftSection={<IconBrandTelegram size={15} />}
            >
              {t("photo.archiveShort")}
            </Button>
          )}
        </Group>

        {r.canSign && (
          <Group mt="md" gap="sm" className="actions-grow" justify="flex-end">
            <Button
              size="md"
              color="red"
              variant="outline"
              leftSection={<IconThumbDown size={18} />}
              onClick={onReject}
              disabled={busy}
            >
              {t("photo.reject")}
            </Button>
            <Button size="md" color="teal" leftSection={<IconCheck size={18} />} onClick={onSign} loading={busy}>
              {t("photo.sign")}
            </Button>
          </Group>
        )}
      </Box>
    </Card>
  );
}
