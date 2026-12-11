"use client";

import { useState } from "react";
import {
  Button,
  Card,
  SimpleGrid,
  Group,
  Text,
  Badge,
  ActionIcon,
  Menu,
  ThemeIcon,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconPlus,
  IconDots,
  IconPencil,
  IconTrash,
  IconShieldHalf,
  IconCrown,
} from "@tabler/icons-react";
import { apiFetch, showError } from "@/lib/client";
import { revealDelay } from "@/lib/anim";
import { Page, PageHeader } from "@/components/Page";
import { useCan } from "@/components/UserContext";
import { useI18n } from "@/components/I18nProvider";
import { RoleFormModal, type RoleRow } from "@/components/RoleFormModal";
import {
  BASE_PAGES,
  SECTIONS,
  parseHiddenPages,
  parsePermissions,
} from "@/lib/permissions";
import { pickName } from "@/lib/i18n/translations";

// Список приходит вместе со страницей — её собирает сервер.
export function RolesClient({ initialRoles }: { initialRoles: RoleRow[] }) {
  const can = useCan();
  const { t, lang } = useI18n();
  const [roles, setRoles] = useState<RoleRow[]>(initialRoles);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RoleRow | null>(null);

  // Перечитываем только после своих действий: создали, изменили, удалили.
  async function load() {
    try {
      const r = await apiFetch<{ roles: RoleRow[] }>("/api/roles");
      setRoles(r.roles);
    } catch (e) {
      showError(e);
    }
  }

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }
  function openEdit(r: RoleRow) {
    setEditing(r);
    setModalOpen(true);
  }

  function confirmDelete(r: RoleRow) {
    modals.openConfirmModal({
      title: t("roles.deleteTitle"),
      children: (
        <Text size="sm">{t("roles.deleteBody", { name: pickName(r, lang) })}</Text>
      ),
      labels: { confirm: t("common.delete"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await apiFetch(`/api/roles/${r.id}`, { method: "DELETE" });
          notifications.show({ color: "teal", message: t("roles.deleted") });
          load();
        } catch (e) {
          showError(e);
        }
      },
    });
  }

  function sectionBadges(r: RoleRow) {
    if (r.isSuperAdmin) return null;
    const perms = parsePermissions(r.permissions);
    const keys = Object.keys(perms);
    // Спрятанные базовые страницы — видно сразу, кому что выключено.
    const hidden = parseHiddenPages(r.permissions);
    const hiddenBadges = BASE_PAGES.filter((p) => hidden.includes(p.key)).map((p) => (
      <Badge key={p.key} variant="outline" color="gray" size="sm" td="line-through">
        {t(p.label)}
      </Badge>
    ));
    if (keys.length === 0)
      return (
        <Group gap={6}>
          <Text size="xs" c="dimmed">
            {t("roles.noAccess")}
          </Text>
          {hiddenBadges}
        </Group>
      );
    return (
      <Group gap={6}>
        {keys.map((k) => {
          const sec = SECTIONS.find((s) => s.key === k);
          return (
            <Badge key={k} variant="light" color="gray" size="sm">
              {sec ? t(`sections.${k}`) : k}: {perms[k].length}
            </Badge>
          );
        })}
        {hiddenBadges}
      </Group>
    );
  }

  return (
    <Page>
      <PageHeader
        title={t("roles.title")}
        subtitle={t("roles.subtitle")}
        action={
          can("roles", "create") && (
            <Button leftSection={<IconPlus size={18} />} onClick={openCreate}>
              {t("roles.create")}
            </Button>
          )
        }
      />

      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing={{ base: "md", sm: "lg" }}>
        {roles.map((r, i) => (
          <Card
            key={r.id}
            p={{ base: "md", sm: "lg" }}
            h="100%"
            className="reveal-up lift"
            style={{ animationDelay: revealDelay(i) }}
          >
            {/* длинное имя роли переносится, а меню (⋯) остаётся справа */}
            <Group justify="space-between" mb="md" wrap="nowrap" align="flex-start">
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <ThemeIcon
                  size={44}
                  radius="md"
                  variant="light"
                  color={r.isSuperAdmin ? "yellow" : "steel"}
                >
                  {r.isSuperAdmin ? (
                    <IconCrown size={24} />
                  ) : (
                    <IconShieldHalf size={24} />
                  )}
                </ThemeIcon>
                <div style={{ minWidth: 0 }}>
                  <Text fw={700} style={{ wordBreak: "break-word" }}>
                    {pickName(r, lang)}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {t("roles.usersCount", { n: r._count?.users ?? 0 })}
                  </Text>
                </div>
              </Group>

              {(can("roles", "update") || can("roles", "delete")) && (
                <Menu position="bottom-end" shadow="md">
                  <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" size="lg" style={{ flex: "none" }}>
                      <IconDots size={18} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    {can("roles", "update") && (
                      <Menu.Item
                        leftSection={<IconPencil size={16} />}
                        onClick={() => openEdit(r)}
                      >
                        {t("common.edit")}
                      </Menu.Item>
                    )}
                    {can("roles", "delete") && (
                      <Menu.Item
                        color="red"
                        leftSection={<IconTrash size={16} />}
                        onClick={() => confirmDelete(r)}
                      >
                        {t("common.delete")}
                      </Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>

            {r.isSuperAdmin ? (
              <Badge variant="gradient" gradient={{ from: "yellow", to: "orange" }}>
                {t("roles.fullAccess")}
              </Badge>
            ) : (
              sectionBadges(r)
            )}
          </Card>
        ))}
      </SimpleGrid>

      <RoleFormModal
        opened={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={load}
        initial={editing}
      />
    </Page>
  );
}
