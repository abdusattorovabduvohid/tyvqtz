"use client";

import { useEffect, useRef, useState } from "react";
import {
  Modal,
  TextInput,
  Button,
  Group,
  Stack,
  Switch,
  Checkbox,
  Table,
  Text,
  Box,
  LoadingOverlay,
  Card,
  Alert,
  SimpleGrid,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconShieldCheck } from "@tabler/icons-react";
import { apiFetch, showError } from "@/lib/client";
import { useI18n } from "@/components/I18nProvider";
import { useGuardedClose } from "@/components/useGuardedClose";
import { useIsMobile, stickyModalFooter } from "@/lib/mobile";
import {
  BASE_PAGES,
  HIDDEN_KEY,
  SECTIONS,
  parseHiddenPages,
  parsePermissions,
  type Action,
  type BasePage,
  type Permissions,
} from "@/lib/permissions";

export interface RoleRow {
  id: string;
  nameRu: string | null;
  nameUz: string;
  isSuperAdmin: boolean;
  permissions: string;
  _count?: { users: number };
}

const ALL_ACTIONS: Action[] = ["view", "create", "update", "delete"];

interface Props {
  opened: boolean;
  onClose: () => void;
  onSaved: () => void;
  initial?: RoleRow | null;
}

export function RoleFormModal({ opened, onClose, onSaved, initial }: Props) {
  const editing = Boolean(initial);
  const { t } = useI18n();
  // на телефоне — во весь экран: матрица прав в узком окне не помещалась
  const isMobile = useIsMobile();
  const [saving, setSaving] = useState(false);
  const [nameRu, setNameRu] = useState("");
  const [nameUz, setNameUz] = useState("");
  const [isSuper, setIsSuper] = useState(false);
  const [perms, setPerms] = useState<Permissions>({});
  // Спрятанные базовые страницы (главная, «Мои этапы»). По умолчанию пусто —
  // новая роль видит их, как и раньше.
  const [hidden, setHidden] = useState<BasePage[]>([]);

  // Снимок формы на момент открытия: отличается от текущей — есть что терять.
  const snapshot = useRef("");
  const snap = (v: {
    nameRu: string;
    nameUz: string;
    isSuper: boolean;
    perms: Permissions;
    hidden: BasePage[];
  }) => JSON.stringify(v);

  useEffect(() => {
    if (opened) {
      const v = {
        nameRu: initial?.nameRu ?? "",
        nameUz: initial?.nameUz ?? "",
        isSuper: initial?.isSuperAdmin ?? false,
        perms: initial ? parsePermissions(initial.permissions) : {},
        hidden: initial ? parseHiddenPages(initial.permissions) : [],
      };
      setNameRu(v.nameRu);
      setNameUz(v.nameUz);
      setIsSuper(v.isSuper);
      setPerms(v.perms);
      setHidden(v.hidden);
      snapshot.current = snap(v);
    }
  }, [opened, initial]);

  const guardedClose = useGuardedClose(
    () => snap({ nameRu, nameUz, isSuper, perms, hidden }) !== snapshot.current,
    onClose
  );

  function togglePage(page: BasePage, visible: boolean) {
    setHidden((prev) =>
      visible ? prev.filter((p) => p !== page) : [...prev.filter((p) => p !== page), page]
    );
  }

  function toggle(section: string, action: Action, checked: boolean) {
    setPerms((prev) => {
      const current = new Set(prev[section] ?? []);
      if (checked) {
        current.add(action);
        // выбор любого действия подразумевает просмотр — если у секции он
        // вообще есть (у подписей фотоотчётов только «update»)
        if (SECTIONS.find((s) => s.key === section)?.actions.includes("view") ?? true) {
          current.add("view");
        }
      } else {
        current.delete(action);
        if (action === "view") current.clear();
      }
      const next = { ...prev };
      if (current.size === 0) delete next[section];
      else next[section] = ALL_ACTIONS.filter((a) => current.has(a));
      return next;
    });
  }

  function toggleSectionAll(section: string, available: Action[], checked: boolean) {
    setPerms((prev) => {
      const next = { ...prev };
      if (checked) next[section] = available;
      else delete next[section];
      return next;
    });
  }

  async function handleSubmit() {
    if (nameUz.trim().length < 2) {
      notifications.show({ color: "red", message: t("roles.enterName") });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        nameUz: nameUz.trim(),
        nameRu: nameRu.trim() || null,
        isSuperAdmin: isSuper,
        permissions: isSuper
          ? {}
          : { ...perms, ...(hidden.length ? { [HIDDEN_KEY]: hidden } : {}) },
      };
      if (editing && initial) {
        await apiFetch(`/api/roles/${initial.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        notifications.show({ color: "teal", message: t("roles.updated") });
      } else {
        await apiFetch("/api/roles", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        notifications.show({ color: "teal", message: t("roles.created") });
      }
      onSaved();
      onClose();
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      opened={opened}
      onClose={guardedClose}
      closeOnClickOutside={false}
      title={editing ? t("roles.modalEdit") : t("roles.modalNew")}
      size="xl"
      fullScreen={isMobile}
    >
      <Box pos="relative">
        <LoadingOverlay visible={saving} />
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput
              label={`${t("roles.name")} (${t("field.uz")})`}
              placeholder="Masalan: Menejer"
              withAsterisk
              value={nameUz}
              onChange={(e) => setNameUz(e.currentTarget.value)}
            />
            <TextInput
              label={`${t("roles.name")} (${t("field.ru")})`}
              placeholder={t("roles.namePlaceholder")}
              value={nameRu}
              onChange={(e) => setNameRu(e.currentTarget.value)}
            />
          </SimpleGrid>

          <Card bg="var(--mantine-color-steel-light)" p="md">
            {/* переключатель не уезжает под текст на узком экране */}
            <Group justify="space-between" wrap="nowrap" align="flex-start">
              <Group gap="sm" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
                <IconShieldCheck size={22} style={{ flex: "none" }} />
                <div style={{ minWidth: 0 }}>
                  <Text fw={600} size="sm">
                    {t("roles.superadmin")}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {t("roles.superadminDesc")}
                  </Text>
                </div>
              </Group>
              <Switch
                checked={isSuper}
                onChange={(e) => setIsSuper(e.currentTarget.checked)}
                size="md"
              />
            </Group>
          </Card>

          {!isSuper && (
            <div className="reveal-fade">
              <Text fw={600} size="sm" mb={2}>
                {t("roles.basePages")}
              </Text>
              <Text size="xs" c="dimmed" mb="xs">
                {t("roles.basePagesDesc")}
              </Text>
              <Card p="sm" withBorder mb="md">
                <Group gap="xl" style={{ rowGap: "var(--mantine-spacing-sm)" }}>
                  {BASE_PAGES.map((p) => (
                    <Switch
                      key={p.key}
                      label={t(p.label)}
                      checked={!hidden.includes(p.key)}
                      onChange={(e) => togglePage(p.key, e.currentTarget.checked)}
                    />
                  ))}
                </Group>
              </Card>

              <Text fw={600} size="sm" mb="xs">
                {t("roles.matrixTitle")}
              </Text>
              {/* В узком окне таблица листается вбок внутри рамки, а не
                  распирает всю модалку */}
              <Card p={0} withBorder>
                <Table.ScrollContainer minWidth={560}>
                  <Table verticalSpacing="sm" horizontalSpacing="md">
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t("roles.colSection")}</Table.Th>
                        {ALL_ACTIONS.map((a) => (
                          <Table.Th key={a} ta="center" w={90}>
                            {t(`action.${a}`)}
                          </Table.Th>
                        ))}
                        <Table.Th ta="center" w={70}>
                          {t("roles.colAll")}
                        </Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {SECTIONS.map((s) => {
                        const selected = new Set(perms[s.key] ?? []);
                        const allChecked = s.actions.every((a) =>
                          selected.has(a)
                        );
                        return (
                          <Table.Tr key={s.key}>
                            <Table.Td>
                              <Text size="sm" fw={500}>
                                {t(`sections.${s.key}`)}
                              </Text>
                              <Text size="xs" c="dimmed">
                                {t(`sections.${s.key}.desc`)}
                              </Text>
                            </Table.Td>
                            {ALL_ACTIONS.map((a) => (
                              <Table.Td key={a} ta="center">
                                {s.actions.includes(a) ? (
                                  <Checkbox
                                    checked={selected.has(a)}
                                    onChange={(e) =>
                                      toggle(s.key, a, e.currentTarget.checked)
                                    }
                                    style={{ display: "inline-flex" }}
                                  />
                                ) : (
                                  <Text c="dimmed">—</Text>
                                )}
                              </Table.Td>
                            ))}
                            <Table.Td ta="center">
                              <Checkbox
                                checked={allChecked}
                                indeterminate={selected.size > 0 && !allChecked}
                                onChange={(e) =>
                                  toggleSectionAll(
                                    s.key,
                                    s.actions,
                                    e.currentTarget.checked
                                  )
                                }
                                style={{ display: "inline-flex" }}
                              />
                            </Table.Td>
                          </Table.Tr>
                        );
                      })}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              </Card>
              <Alert mt="sm" color="gray" variant="light" p="xs">
                <Text size="xs">{t("roles.viewNote")}</Text>
              </Alert>
            </div>
          )}

          <Group justify="flex-end" style={stickyModalFooter}>
            <Button variant="default" onClick={guardedClose}>
              {t("common.cancel")}
            </Button>
            <Button onClick={handleSubmit} loading={saving}>
              {editing ? t("common.save") : t("common.create")}
            </Button>
          </Group>
        </Stack>
      </Box>
    </Modal>
  );
}
