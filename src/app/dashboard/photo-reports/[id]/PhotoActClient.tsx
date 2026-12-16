"use client";

import Link from "next/link";
import { Alert, Anchor, Badge, Box, Button, Card, Group, Stack, Table, Text, Title } from "@mantine/core";
import {
  IconArrowLeft,
  IconBrandTelegram,
  IconCheck,
  IconHourglass,
  IconPhotoOff,
  IconPrinter,
  IconX,
} from "@tabler/icons-react";
import { formatDateTimeWeekday } from "@/lib/format";
import { pickName } from "@/lib/i18n/translations";
import { PHOTO_STATUS_COLOR, PHOTO_STEPS } from "@/lib/photo-common";
import type { PhotoAct } from "@/lib/photo-reports";
import { Page } from "@/components/Page";
import { useI18n } from "@/components/I18nProvider";

type Person = PhotoAct["by"];

export function PhotoActClient({ act, generatedAt }: { act: PhotoAct; generatedAt: string }) {
  const { t, lang } = useI18n();
  const when = (iso: string) => formatDateTimeWeekday(iso, lang);
  const who = (p: Person) =>
    [pickName({ nameUz: p.roleUz, nameRu: p.roleRu }, lang), p.seh ? t("wd.sehShort", { n: p.seh }) : null]
      .filter(Boolean)
      .join(" · ");

  const archiveLinkEl = act.archiveUrl ? (
    <Anchor href={act.archiveUrl} target="_blank" rel="noopener noreferrer" className="no-print" size="sm" fw={700}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
        <IconBrandTelegram size={15} />
        {t("photo.openArchive")}
      </span>
    </Anchor>
  ) : null;

  const facts: { label: string; value: React.ReactNode }[] = [
    { label: t("photo.wagonNumber"), value: <Text fw={800}>№ {act.wagonNumber}</Text> },
    {
      label: t("photo.actStatus"),
      value: (
        <Badge color={PHOTO_STATUS_COLOR[act.status]} variant="light">
          {t(`photo.status.${act.status}`)}
        </Badge>
      ),
    },
    { label: t("photo.actTaken"), value: when(act.createdAt) },
    {
      label: t("photo.actBy"),
      value: (
        <>
          <Text fw={700}>{act.by.name}</Text>
          <Text size="sm" c="dimmed">
            {who(act.by)}
          </Text>
        </>
      ),
    },
    { label: t("photo.actDevice"), value: act.device || "—" },
    { label: t("photo.actSize"), value: `${act.kb} KB` },
    {
      label: t("photo.actHash"),
      value: (
        <Text ff="monospace" size="sm" style={{ wordBreak: "break-all" }}>
          {act.sha256 ?? "—"}
        </Text>
      ),
    },
    {
      label: t("photo.actArchive"),
      value: act.archivedAt ? (
        <Stack gap={2}>
          <Text>{t("photo.actArchived", { at: when(act.archivedAt) })}</Text>
          {archiveLinkEl}
        </Stack>
      ) : (
        <Text c="dimmed">{t("photo.actNotArchived")}</Text>
      ),
    },
    { label: t("photo.actId"), value: <Text ff="monospace" size="sm">{act.id}</Text> },
  ];

  return (
    <Page>
      <Group justify="space-between" mb="md" className="no-print">
        <Button component={Link} href="/dashboard/photo-reports" variant="subtle" leftSection={<IconArrowLeft size={16} />}>
          {t("common.back")}
        </Button>
        <Button leftSection={<IconPrinter size={16} />} onClick={() => window.print()}>
          {t("photo.print")}
        </Button>
      </Group>

      <Card p={{ base: "md", sm: "xl" }} maw={860} mx="auto" className="act-sheet">
        <Stack gap="lg">
          <div>
            <Title order={2}>{t("photo.actTitle")}</Title>
            <Text c="dimmed">№ {act.wagonNumber}</Text>
          </div>

          {act.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={act.photoUrl}
              alt={`№ ${act.wagonNumber}`}
              className="act-photo"
              style={{
                display: "block",
                width: "100%",
                maxHeight: "70vh",
                objectFit: "contain",
                background: "#000",
                borderRadius: 10,
              }}
            />
          ) : (
            <Alert color="gray" variant="light" icon={<IconPhotoOff size={18} />}>
              <Stack gap={4}>
                <Text size="sm">{act.archivedAt ? t("photo.removed") : t("photo.noImage")}</Text>
                {archiveLinkEl}
              </Stack>
            </Alert>
          )}

          <Table withTableBorder withColumnBorders verticalSpacing="sm" className="act-block">
            <Table.Tbody>
              {facts.map((f) => (
                <Table.Tr key={f.label}>
                  <Table.Th w="34%" style={{ verticalAlign: "top" }}>
                    {f.label}
                  </Table.Th>
                  <Table.Td>{f.value}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>

          <div>
            <Title order={4} mb="sm">
              {t("photo.actSigns")}
            </Title>
            <Stack gap="sm">
              {PHOTO_STEPS.map((step) => {
                const label = step === "master" ? t("photo.stepMaster") : t("photo.stepOtk");
                const s = act.signs.find((x) => x.step === step);
                const pending =
                  act.status === step ? t("photo.waiting") : act.status === "rejected" ? t("photo.closed") : t("photo.afterMaster");
                return (
                  <Box
                    key={step}
                    className="act-block"
                    p="md"
                    style={{ border: "1px solid var(--mantine-color-gray-3)", borderRadius: 10 }}
                  >
                    <Group justify="space-between" gap="xs" mb={s ? 6 : 0}>
                      <Text fw={800}>{label}</Text>
                      {s ? (
                        <Badge
                          color={s.decision === "accepted" ? "teal" : "red"}
                          variant="light"
                          leftSection={s.decision === "accepted" ? <IconCheck size={12} /> : <IconX size={12} />}
                        >
                          {s.decision === "accepted" ? t("photo.accepted") : t("photo.rejected")}
                        </Badge>
                      ) : (
                        <Badge color="gray" variant="light" leftSection={<IconHourglass size={12} />}>
                          {pending}
                        </Badge>
                      )}
                    </Group>
                    {s && (
                      <Stack gap={2}>
                        <Text fw={700}>{s.by.name}</Text>
                        <Text size="sm" c="dimmed">
                          {who(s.by)}
                        </Text>
                        <Text size="sm" fw={600} style={{ fontVariantNumeric: "tabular-nums" }}>
                          {when(s.signedAt)}
                        </Text>
                        {s.device && (
                          <Text size="xs" c="dimmed">
                            {t("photo.actDevice")}: {s.device}
                          </Text>
                        )}
                        {s.comment && (
                          <Text size="sm" c="red.7" mt={4}>
                            {t("photo.reason", { text: s.comment })}
                          </Text>
                        )}
                      </Stack>
                    )}
                  </Box>
                );
              })}
            </Stack>
          </div>

          <Stack gap={4} className="act-block">
            <Text size="xs" c="dimmed">
              {t("photo.actNote")}
            </Text>
            <Text size="xs" c="dimmed">
              {t("photo.actGenerated", { at: when(generatedAt) })}
            </Text>
          </Stack>
        </Stack>
      </Card>
    </Page>
  );
}
