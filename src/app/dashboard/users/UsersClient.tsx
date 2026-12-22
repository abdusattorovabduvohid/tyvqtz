"use client";

import { Fragment, useCallback, useState } from "react";
import {
  Button,
  Card,
  Table,
  Group,
  Avatar,
  Text,
  Badge,
  ActionIcon,
  Menu,
  Center,
  TextInput,
  CopyButton,
  Tooltip,
  Box,
} from "@mantine/core";
import { modals } from "@mantine/modals";
import { notifications } from "@mantine/notifications";
import {
  IconPlus,
  IconDots,
  IconPencil,
  IconTrash,
  IconSearch,
  IconBrandTelegram,
  IconDeviceMobile,
  IconEye,
  IconEyeOff,
  IconCopy,
  IconCheck,
  IconUserOff,
  IconUserCheck,
} from "@tabler/icons-react";
import { apiFetch, showError } from "@/lib/client";
import { Page, PageHeader } from "@/components/Page";
import { useCan, useUser } from "@/components/UserContext";
import { useI18n } from "@/components/I18nProvider";
import { pickName } from "@/lib/i18n/translations";
import type { NameOption } from "@/lib/options";
import { revealDelay } from "@/lib/anim";
import { NOTIFICATIONS_UI_ENABLED } from "@/lib/features";
import { UserFormModal, type UserRow } from "@/components/UserFormModal";


// С колонкой уведомлений строка не помещается в телефон: пусть таблица
// скроллится вбок, а не давит текст в столбик.
const BASE_TABLE_WIDTH = NOTIFICATIONS_UI_ENABLED ? 840 : 680;

// Список приходит вместе со страницей — её собирает сервер, поэтому
// загрузки при открытии здесь нет.
export function UsersClient({
  initialUsers,
  roles: roleOptions,
}: {
  initialUsers: UserRow[];
  roles: NameOption[];
}) {
  const can = useCan();
  const me = useUser();
  const { t, lang } = useI18n();
  const [users, setUsers] = useState<UserRow[]>(initialUsers);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  // Пароли открыты по умолчанию — ради этого колонку и завели. Кнопка-глаз
  // нужна на минуту, когда к столу подошли: прятать по одному бессмысленно.
  const [showPasswords, setShowPasswords] = useState(true);
  // id выбранного отдела (роли); null — показываем всех, разбив по отделам
  const [roleFilter, setRoleFilter] = useState<string | null>(null);

  // Перечитываем только после своих действий. Роли меняются раз в год —
  // их принесла страница, заново не спрашиваем.
  const load = useCallback(async () => {
    try {
      const u = await apiFetch<{ users: UserRow[] }>("/api/users");
      setUsers(u.users);
    } catch (e) {
      showError(e);
    }
  }, []);

  const roles = roleOptions.map((x) => ({
    value: x.id,
    label: pickName(x, lang),
  }));

  function openCreate() {
    setEditing(null);
    setModalOpen(true);
  }
  function openEdit(u: UserRow) {
    setEditing(u);
    setModalOpen(true);
  }

  // Ушедшего сотрудника отключаем, а не удаляем: удаление стёрло бы его
  // подписи и фотоотчёты. Отключённый войти не сможет (lib/auth.ts), а
  // открытые сессии отвалятся на первом же запросе.
  function confirmDeactivate(u: UserRow) {
    modals.openConfirmModal({
      title: t("users.deactivateTitle"),
      children: (
        <Text size="sm">
          {t("users.deactivateBody", { name: `${u.firstName} ${u.lastName}` })}
        </Text>
      ),
      labels: { confirm: t("users.deactivate"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: () => setActive(u, false),
    });
  }

  async function setActive(u: UserRow, isActive: boolean) {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      notifications.show({
        color: "teal",
        message: isActive ? t("users.reactivated") : t("users.deactivated"),
      });
      load();
    } catch (e) {
      showError(e);
    }
  }

  function confirmDelete(u: UserRow) {
    modals.openConfirmModal({
      title: t("users.deleteTitle"),
      children: (
        <Text size="sm">
          {t("users.deleteBody", { name: `${u.firstName} ${u.lastName}` })}
        </Text>
      ),
      labels: { confirm: t("users.deleteForever"), cancel: t("common.cancel") },
      confirmProps: { color: "red" },
      onConfirm: async () => {
        try {
          await apiFetch(`/api/users/${u.id}`, { method: "DELETE" });
          notifications.show({ color: "teal", message: t("users.deleted") });
          load();
        } catch (e) {
          showError(e);
        }
      },
    });
  }

  // Считаем по активным: отключённому сотруднику телеграм и не нужен.
  const noTelegram = users.filter(
    (u) => u.isActive && !u.telegramLinked
  ).length;

  const searched = users.filter((u) =>
    [u.firstName, u.lastName, u.middleName, u.login, u.role.nameRu, u.role.nameUz]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  // Роль у нас заодно и отдел: ТТНХ, ОКП, склад — это роли. Людей за
  // полсотни, и без разбивки нужного каждый раз искали поиском.
  function groupByRole(list: UserRow[]) {
    const map = new Map<string, { id: string; label: string; users: UserRow[] }>();
    for (const u of list) {
      const g = map.get(u.role.id) ?? {
        id: u.role.id,
        label: pickName(u.role, lang),
        users: [],
      };
      g.users.push(u);
      map.set(u.role.id, g);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }

  // Кнопки отделов строим по всем людям, а не по найденным: иначе набор
  // кнопок прыгал бы при каждой букве в поиске. Число на кнопке — сколько
  // человек из отдела попало в текущий поиск.
  const roleTabs = groupByRole(users);
  const searchedByRole = new Map(
    groupByRole(searched).map((g) => [g.id, g.users.length])
  );

  const filtered = roleFilter
    ? searched.filter((u) => u.role.id === roleFilter)
    : searched;
  const groups = groupByRole(filtered);

  // Открытый пароль сервер отдаёт только супер-админу, остальным колонку
  // нечем заполнять — её и не рисуем.
  const canSeePasswords = me.role.isSuperAdmin;
  const tableMinWidth = BASE_TABLE_WIDTH + (canSeePasswords ? 150 : 0);
  // user, login, role, status, кнопки + необязательные пароль и уведомления
  const colCount =
    5 + (canSeePasswords ? 1 : 0) + (NOTIFICATIONS_UI_ENABLED ? 1 : 0);

  // Люди, заведённые до появления открытого пароля: в базе только хеш,
  // вытащить из него исходный пароль нельзя — придётся задать новый.
  const noPassword = canSeePasswords
    ? users.filter((u) => u.isActive && !u.passwordPlain).length
    : 0;

  // Копируется ровно то, что на экране: сузили поиском или кнопкой отдела —
  // уйдёт только эта часть. Отделы отбиваем заголовком, чтобы список можно
  // было переслать как есть.
  const listText = groups
    .map(
      (g) =>
        `${g.label}\n` +
        g.users
          .map(
            (u, i) =>
              `${i + 1}. ${u.lastName} ${u.firstName} — ${u.login} / ${
                u.passwordPlain || t("users.pwUnknown")
              }`
          )
          .join("\n")
    )
    .join("\n\n");

  // Куски строки — общие для таблицы (компьютер) и карточек (телефон).
  const passwordText = (u: UserRow) =>
    u.passwordPlain ? (
      <Text span size="sm" ff="monospace">
        {showPasswords ? u.passwordPlain : "••••••"}
      </Text>
    ) : (
      <Text span size="sm" c="dimmed">
        {t("users.pwUnknown")}
      </Text>
    );

  // Кто подключил телеграм. Нужно на разборах: сотрудник говорит «мне не
  // сообщили», а видно, что он сам не подключился — уведомлению просто
  // некуда было прийти.
  const notifyBadges = (u: UserRow) => (
    <>
      {u.telegramLinked ? (
        <Badge
          variant="light"
          color="teal"
          leftSection={<IconBrandTelegram size={12} />}
        >
          {u.telegramUsername ? `@${u.telegramUsername}` : t("users.tgOn")}
        </Badge>
      ) : (
        <Badge variant="light" color="red">
          {t("users.tgOff")}
        </Badge>
      )}
      {(u.pushDevices ?? 0) > 0 && (
        <Badge
          variant="light"
          color="gray"
          leftSection={<IconDeviceMobile size={12} />}
        >
          {u.pushDevices}
        </Badge>
      )}
    </>
  );

  const statusBadge = (u: UserRow) =>
    u.isActive ? (
      <Badge variant="dot" color="teal">
        {t("users.active")}
      </Badge>
    ) : (
      <Badge variant="dot" color="gray">
        {t("users.inactive")}
      </Badge>
    );

  const rowMenu = (u: UserRow) =>
    (can("users", "update") || can("users", "delete")) && (
      <Menu position="bottom-end" shadow="md">
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            aria-label={t("common.edit")}
          >
            <IconDots size={18} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {can("users", "update") && (
            <Menu.Item
              leftSection={<IconPencil size={16} />}
              onClick={() => openEdit(u)}
            >
              {t("common.edit")}
            </Menu.Item>
          )}
          {can("users", "update") && u.id !== me.id && (
            u.isActive ? (
              <Menu.Item
                leftSection={<IconUserOff size={16} />}
                onClick={() => confirmDeactivate(u)}
              >
                {t("users.deactivate")}
              </Menu.Item>
            ) : (
              <Menu.Item
                leftSection={<IconUserCheck size={16} />}
                onClick={() => setActive(u, true)}
              >
                {t("users.reactivate")}
              </Menu.Item>
            )
          )}
          {can("users", "delete") && u.id !== me.id && (
            <>
              <Menu.Divider />
              <Menu.Item
                color="red"
                leftSection={<IconTrash size={16} />}
                onClick={() => confirmDelete(u)}
              >
                {t("users.deleteForever")}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    );

  return (
    <Page>
      <PageHeader
        title={t("users.title")}
        subtitle={t("users.subtitle")}
        action={
          can("users", "create") && (
            <Button leftSection={<IconPlus size={18} />} onClick={openCreate}>
              {t("users.create")}
            </Button>
          )
        }
      />

      <Card p={0}>
        <Group p="md" justify="space-between">
          <TextInput
            placeholder={t("common.search")}
            leftSection={<IconSearch size={16} />}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            w={{ base: "100%", sm: 280 }}
          />
          <Group gap="sm">
            {NOTIFICATIONS_UI_ENABLED && noTelegram > 0 && (
              <Badge variant="light" color="red">
                {t("users.tgMissing", { n: noTelegram })}
              </Badge>
            )}
            {noPassword > 0 && (
              <Badge variant="light" color="orange">
                {t("users.pwMissing", { n: noPassword })}
              </Badge>
            )}
            {canSeePasswords && (
              <>
                <Tooltip
                  label={showPasswords ? t("users.pwHide") : t("users.pwShow")}
                >
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    onClick={() => setShowPasswords((v) => !v)}
                    aria-label={
                      showPasswords ? t("users.pwHide") : t("users.pwShow")
                    }
                  >
                    {showPasswords ? (
                      <IconEyeOff size={18} />
                    ) : (
                      <IconEye size={18} />
                    )}
                  </ActionIcon>
                </Tooltip>
                <CopyButton value={listText}>
                  {({ copied, copy }) => (
                    <Tooltip label={t("users.copyHint")} multiline w={260}>
                      <Button
                        variant="light"
                        size="compact-sm"
                        color={copied ? "teal" : undefined}
                        leftSection={
                          copied ? (
                            <IconCheck size={16} />
                          ) : (
                            <IconCopy size={16} />
                          )
                        }
                        onClick={copy}
                        disabled={filtered.length === 0}
                      >
                        {copied ? t("common.copied") : t("users.copyList")}
                      </Button>
                    </Tooltip>
                  )}
                </CopyButton>
              </>
            )}
            <Text size="sm" c="dimmed">
              {t("common.total")}: {filtered.length}
            </Text>
          </Group>
        </Group>

        {/* Отделы одним нажатием: ТТНХ, ОКП и прочие — это роли, так что
            кнопки строятся из них самих. Появилась роль — появилась кнопка. */}
        {roleTabs.length > 1 && (
          <Group px="md" pb="md" gap="xs" wrap="wrap">
            <Button
              size="compact-sm"
              variant={roleFilter === null ? "filled" : "light"}
              color="gray"
              onClick={() => setRoleFilter(null)}
            >
              {t("users.filterAll")} ({searched.length})
            </Button>
            {roleTabs.map((g) => (
              <Button
                key={g.id}
                size="compact-sm"
                variant={roleFilter === g.id ? "filled" : "light"}
                onClick={() =>
                  setRoleFilter((cur) => (cur === g.id ? null : g.id))
                }
              >
                {g.label} ({searchedByRole.get(g.id) ?? 0})
              </Button>
            ))}
          </Group>
        )}

        {filtered.length === 0 ? (
          <Center py={60}>
            <Text c="dimmed">{t("users.empty")}</Text>
          </Center>
        ) : (
          <>
            {/* Телефон: карточки. В таблице правка (⋯) стояла в последней
                колонке, и до неё приходилось листать вбок мимо всех полей. */}
            <Box hiddenFrom="sm">
              {groups.map((g) => (
                <Fragment key={g.id}>
                  {roleFilter === null && (
                    <Group
                      gap={8}
                      px="md"
                      py={8}
                      bg="var(--mantine-color-gray-0)"
                      style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}
                    >
                      <Text fw={700} size="xs" tt="uppercase">
                        {g.label}
                      </Text>
                      <Badge size="xs" variant="light" color="gray">
                        {g.users.length}
                      </Badge>
                    </Group>
                  )}
                  {g.users.map((u) => (
                    <Group
                      key={u.id}
                      wrap="nowrap"
                      align="flex-start"
                      gap="sm"
                      px="md"
                      py="sm"
                      style={{ borderTop: "1px solid var(--mantine-color-gray-2)" }}
                    >
                      <Avatar src={u.photo || undefined} radius="xl" color="steel">
                        {u.firstName?.[0]}
                        {u.lastName?.[0]}
                      </Avatar>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Group gap={6} wrap="nowrap">
                          <Text fw={600} size="sm" truncate>
                            {u.lastName} {u.firstName}
                          </Text>
                          {u.seh && (
                            <Badge size="xs" variant="light" color="steel" style={{ flex: "none" }}>
                              {t("wd.sehShort", { n: u.seh })}
                            </Badge>
                          )}
                        </Group>
                        {u.middleName && (
                          <Text size="xs" c="dimmed">
                            {u.middleName}
                          </Text>
                        )}
                        <Text size="sm" mt={4} style={{ wordBreak: "break-all" }}>
                          {u.login}
                          {canSeePasswords && (
                            <>
                              <Text span c="dimmed">
                                {" / "}
                              </Text>
                              {passwordText(u)}
                            </>
                          )}
                        </Text>
                        <Group gap={6} mt={6}>
                          {/* роль видна по заголовку группы; при фильтре — по кнопке */}
                          {statusBadge(u)}
                          {NOTIFICATIONS_UI_ENABLED && notifyBadges(u)}
                        </Group>
                      </div>
                      {rowMenu(u)}
                    </Group>
                  ))}
                </Fragment>
              ))}
            </Box>

            <Table.ScrollContainer minWidth={tableMinWidth} visibleFrom="sm">
              <Table verticalSpacing="sm" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t("users.col.user")}</Table.Th>
                    <Table.Th>{t("users.col.login")}</Table.Th>
                    {canSeePasswords && (
                      <Table.Th>{t("users.col.password")}</Table.Th>
                    )}
                    <Table.Th>{t("users.col.role")}</Table.Th>
                    {NOTIFICATIONS_UI_ENABLED && (
                      <Table.Th>{t("users.col.notify")}</Table.Th>
                    )}
                    <Table.Th>{t("users.col.status")}</Table.Th>
                    <Table.Th w={60}></Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {groups.map((g) => (
                    <Fragment key={g.id}>
                      {/* Когда отдел не выбран, отбиваем группы заголовком:
                          иначе полсотни человек идут сплошняком. */}
                      {roleFilter === null && (
                        <Table.Tr>
                          <Table.Td
                            colSpan={colCount}
                            bg="var(--mantine-color-gray-0)"
                          >
                            <Group gap={8}>
                              <Text fw={700} size="xs" tt="uppercase">
                                {g.label}
                              </Text>
                              <Badge size="xs" variant="light" color="gray">
                                {g.users.length}
                              </Badge>
                            </Group>
                          </Table.Td>
                        </Table.Tr>
                      )}
                      {g.users.map((u, i) => (
                        <Table.Tr
                          key={u.id}
                          className="reveal-up"
                          style={{ animationDelay: revealDelay(i) }}
                        >
                          <Table.Td>
                            <Group gap="sm">
                              <Avatar
                                src={u.photo || undefined}
                                radius="xl"
                                color="steel"
                              >
                                {u.firstName?.[0]}
                                {u.lastName?.[0]}
                              </Avatar>
                              <div>
                                <Group gap={6} wrap="nowrap">
                                  <Text fw={600} size="sm">
                                    {u.lastName} {u.firstName}
                                  </Text>
                                  {u.seh && (
                                    <Badge size="xs" variant="light" color="steel">
                                      {t("wd.sehShort", { n: u.seh })}
                                    </Badge>
                                  )}
                                </Group>
                                {u.middleName && (
                                  <Text size="xs" c="dimmed">
                                    {u.middleName}
                                  </Text>
                                )}
                              </div>
                            </Group>
                          </Table.Td>
                          <Table.Td>
                            <Text size="sm">{u.login}</Text>
                          </Table.Td>
                          {/* Пароль рядом с логином: раньше его приходилось
                              открывать в карточке каждого человека по очереди. */}
                          {canSeePasswords && <Table.Td>{passwordText(u)}</Table.Td>}
                          <Table.Td>
                            <Badge variant="light" color="blue">
                              {pickName(u.role, lang)}
                            </Badge>
                          </Table.Td>
                          {NOTIFICATIONS_UI_ENABLED && (
                            <Table.Td>
                              <Group gap={6} wrap="nowrap">
                                {notifyBadges(u)}
                              </Group>
                            </Table.Td>
                          )}
                          <Table.Td>{statusBadge(u)}</Table.Td>
                          <Table.Td>{rowMenu(u)}</Table.Td>
                        </Table.Tr>
                      ))}
                    </Fragment>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </>
        )}
      </Card>

      <UserFormModal
        opened={modalOpen}
        onClose={() => setModalOpen(false)}
        onSaved={load}
        roles={roles}
        initial={editing}
      />
    </Page>
  );
}
