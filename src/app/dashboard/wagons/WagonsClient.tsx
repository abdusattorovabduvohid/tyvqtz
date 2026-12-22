"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  Button,
  Card,
  SimpleGrid,
  Text,
  Center,
  Stack,
  ThemeIcon,
  SegmentedControl,
  Box,
  Group,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPlus, IconBox } from "@tabler/icons-react";
import { apiFetch, showLoadError } from "@/lib/client";
import { useVisiblePoll } from "@/lib/use-poll";
import { WagonDeleteModal } from "@/components/WagonDeleteModal";
import { Page, PageHeader } from "@/components/Page";
import { useCan } from "@/components/UserContext";
import { useI18n } from "@/components/I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import type { NameOption } from "@/lib/options";
import { WagonCard, type WagonListItem as Wagon } from "@/components/WagonCard";

// Форма создания — отдельным чанком. Список вагонов открывают с телефона
// каждый день, а создают их редко и не все: незачем возить эту форму в
// бандле страницы. Грузится при первом нажатии «Создать вагон».
const WagonCreateModal = dynamic(
  () => import("@/components/WagonCreateModal").then((m) => m.WagonCreateModal),
  { ssr: false }
);

const FILTER_KEY = "wagons.status";

// Список уже пришёл вместе со страницей (её собрал сервер), поэтому здесь
// нет загрузки при открытии — только перечитывание после своих действий.
export function WagonsClient({
  initialWagons,
  types: typeOptions,
}: {
  initialWagons: Wagon[];
  types: NameOption[];
}) {
  const can = useCan();
  const { t, lang } = useI18n();
  const params = useSearchParams();
  const [statusFilter, setFilterState] = useState<string>(
    params.get("status") || "all"
  );
  const [deleting, setDeleting] = useState<Wagon | null>(null);

  // Фильтр раньше сбрасывался на «Все», стоило открыть вагон и вернуться
  // назад. Теперь он живёт в адресе (?status=) и в sessionStorage вкладки.
  const setStatusFilter = useCallback((v: string) => {
    setFilterState(v);
    try {
      sessionStorage.setItem(FILTER_KEY, v);
    } catch {}
    const url = new URL(window.location.href);
    if (v === "all") url.searchParams.delete("status");
    else url.searchParams.set("status", v);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  // адрес без ?status= — берём фильтр, оставленный в этой вкладке
  useEffect(() => {
    if (params.get("status")) return;
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(FILTER_KEY);
    } catch {}
    if (saved && saved !== "all") setStatusFilter(saved);
    // только при открытии страницы
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [wagons, setWagons] = useState<Wagon[]>(initialWagons);
  const [modalOpen, setModalOpen] = useState(false);
  // после первого открытия форму держим смонтированной — иначе при закрытии
  // она пропадала бы мгновенно, без анимации
  const [modalUsed, setModalUsed] = useState(false);

  // Типы вагонов меняются раз в год, поэтому после создания и удаления
  // перечитываем только сами вагоны.
  const load = useCallback(async () => {
    try {
      const w = await apiFetch<{ wagons: Wagon[] }>("/api/wagons");
      setWagons(w.wagons);
    } catch (e) {
      showLoadError(e);
    }
  }, []);

  // Статусы меняют другие люди (приняли день — вагон ушёл в «Готов»), а
  // список раньше стоял как при открытии. Раз в минуту хватает.
  useVisiblePoll(load, 60_000);

  const types = typeOptions.map((x) => ({
    value: x.id,
    label: pickName(x, lang),
  }));

  function confirmDelete(w: Wagon) {
    setDeleting(w);
  }

  const counts = wagons.reduce(
    (acc, w) => {
      acc[w.status] = (acc[w.status] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );
  const filtered =
    statusFilter === "all"
      ? wagons
      : wagons.filter((w) => w.status === statusFilter);
  const segData = [
    { value: "all", label: `${t("wagons.filterAll")} (${wagons.length})` },
    { value: "pending", label: `${t("wstatus.pending")} (${counts.pending || 0})` },
    {
      value: "in_progress",
      label: `${t("wstatus.in_progress")} (${counts.in_progress || 0})`,
    },
    { value: "done", label: `${t("wstatus.done")} (${counts.done || 0})` },
    { value: "blocked", label: `${t("wstatus.blocked")} (${counts.blocked || 0})` },
  ];

  return (
    <Page>
      <PageHeader
        title={t("wagons.title")}
        subtitle={t("wagons.subtitle")}
        action={
          can("wagons", "create") && (
            <Button
              leftSection={<IconPlus size={18} />}
              onClick={() => {
                setModalUsed(true);
                setModalOpen(true);
              }}
            >
              {t("wagons.create")}
            </Button>
          )
        }
      />

      {wagons.length > 0 && (
        <>
          <Box visibleFrom="md" style={{ overflowX: "auto" }} mb="lg">
            <SegmentedControl
              value={statusFilter}
              onChange={setStatusFilter}
              data={segData}
            />
          </Box>
          {/* Телефон и планшет: пять фильтров в одну полосу не влезали и
              уезжали за край — что их можно листать вбок, никто не видел.
              Здесь они переносятся по строкам, видны все сразу. */}
          <Group hiddenFrom="md" gap={6} mb="md">
            {segData.map((d) => {
              const on = statusFilter === d.value;
              return (
                <Button
                  key={d.value}
                  size="xs"
                  radius="xl"
                  variant={on ? "filled" : "light"}
                  color={on ? "steel" : "gray"}
                  onClick={() => setStatusFilter(d.value)}
                  aria-pressed={on}
                >
                  {d.label}
                </Button>
              );
            })}
          </Group>
        </>
      )}

      {wagons.length === 0 ? (
        <Card>
          <Center py={60}>
            <Stack align="center">
              <ThemeIcon size={60} radius="xl" variant="light" color="steel">
                <IconBox size={32} />
              </ThemeIcon>
              <Text c="dimmed">{t("wagons.empty")}</Text>
            </Stack>
          </Center>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <Center py={60}>
            <Text c="dimmed">{t("wagons.empty")}</Text>
          </Center>
        </Card>
      ) : (
        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing={{ base: "md", sm: "lg" }}>
          {filtered.map((w, i) => (
            <WagonCard
              key={w.id}
              w={w}
              index={i}
              canDelete={can("wagons", "delete")}
              onDelete={confirmDelete}
            />
          ))}
        </SimpleGrid>
      )}

      <WagonDeleteModal
        wagon={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          notifications.show({ color: "teal", message: t("wagons.deleted") });
          load();
        }}
      />

      {modalUsed && (
        <WagonCreateModal
          opened={modalOpen}
          onClose={() => setModalOpen(false)}
          onCreated={load}
          types={types}
        />
      )}
    </Page>
  );
}
