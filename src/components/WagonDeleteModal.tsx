"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Group, List, Loader, Modal, Stack, Text, TextInput } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { apiFetch, errorText } from "@/lib/client";
import { pickName } from "@/lib/i18n/translations";
import type { WagonDetailResponse } from "@/lib/wagon-detail";
import { useI18n } from "./I18nProvider";

type Target = { id: string; number: string; nameRu: string | null; nameUz: string };

type Loss = { stages: number; accepted: number; rejected: number; approvals: number };

/**
 * Удаление вагона.
 *
 * Раньше было обычное «Удалить? — Да», а за ним каскадом уходили все этапы,
 * подписи приёмки, причины отказов и лист согласования. Одно случайное
 * касание — и пропадала история за месяцы. Теперь окно сначала считает, что
 * именно пропадёт, а если подписи есть — просит набрать номер вагона.
 */
export function WagonDeleteModal({
  wagon,
  onClose,
  onDeleted,
}: {
  wagon: Target | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { t, lang } = useI18n();
  const [loss, setLoss] = useState<Loss | null>(null);
  const [lossFailed, setLossFailed] = useState(false);
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wagon) return;
    setLoss(null);
    setLossFailed(false);
    setTyped("");
    setError(null);
    let alive = true;
    apiFetch<WagonDetailResponse>(`/api/wagons/${wagon.id}`)
      .then(({ wagon: w }) => {
        if (!alive) return;
        const signs = w.stages.flatMap((s) => s.signoffs);
        setLoss({
          stages: w.stages.length,
          accepted: signs.filter((x) => x.decision === "accepted").length,
          rejected:
            signs.filter((x) => x.decision === "rejected").length +
            w.creationApprovers.filter((a) => a.decision === "denied").length,
          approvals: w.creationApprovers.filter((a) => a.decision === "approved").length,
        });
      })
      .catch(() => alive && setLossFailed(true));
    return () => {
      alive = false;
    };
  }, [wagon]);

  // Не смогли посчитать — считаем, что подписи есть: лучше лишний раз
  // попросить номер, чем снести историю одним касанием.
  const hasHistory = lossFailed || (!!loss && loss.accepted + loss.rejected + loss.approvals > 0);
  const numberOk = !hasHistory || typed.trim() === wagon?.number;
  const ready = (!!loss || lossFailed) && numberOk;

  async function remove() {
    if (!wagon || !ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch(`/api/wagons/${wagon.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      opened={!!wagon}
      onClose={onClose}
      title={t("wagons.deleteTitle")}
      radius="md"
      closeOnClickOutside={false}
    >
      {wagon && (
        <Stack gap="md">
          <Text size="sm">
            {t("wagons.deleteBody", { name: pickName(wagon, lang), number: wagon.number })}
          </Text>

          {!loss && !lossFailed ? (
            <Group gap="xs">
              <Loader size="sm" />
              <Text size="sm" c="#5b6478">
                {t("wagons.delCounting")}
              </Text>
            </Group>
          ) : loss ? (
            <Alert color="red" variant="light" icon={<IconAlertTriangle size={16} />} p="sm">
              <Text size="sm" fw={600} mb={4}>
                {t("wagons.delWill")}
              </Text>
              <List size="sm" spacing={2}>
                <List.Item>{t("wagons.delStages", { n: loss.stages })}</List.Item>
                {loss.accepted > 0 && <List.Item>{t("wagons.delSigns", { n: loss.accepted })}</List.Item>}
                {loss.rejected > 0 && <List.Item>{t("wagons.delRejects", { n: loss.rejected })}</List.Item>}
                {loss.approvals > 0 && (
                  <List.Item>{t("wagons.delApprovals", { n: loss.approvals })}</List.Item>
                )}
              </List>
              {!hasHistory && (
                <Text size="sm" mt={4}>
                  {t("wagons.delNothing")}
                </Text>
              )}
            </Alert>
          ) : null}

          {hasHistory && (
            <TextInput
              label={t("wagons.delType", { number: wagon.number })}
              value={typed}
              onChange={(e) => setTyped(e.currentTarget.value)}
              autoComplete="off"
              data-autofocus
              onKeyDown={(e) => {
                if (e.key === "Enter") remove();
              }}
            />
          )}

          {error && (
            <Alert color="red" variant="light" p="xs">
              <Text size="sm">{error}</Text>
            </Alert>
          )}

          <Group justify="flex-end">
            <Button variant="default" onClick={onClose} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button color="red" onClick={remove} loading={saving} disabled={!ready}>
              {t("common.delete")}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
