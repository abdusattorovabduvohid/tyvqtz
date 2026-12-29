"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  AppShell,
  Burger,
  Group,
  Text,
  UnstyledButton,
  Avatar,
  Menu,
  rem,
  Box,
  Portal,
  ScrollArea,
} from "@mantine/core";
import { useFocusReturn, useFocusTrap, useMediaQuery } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import {
  IconUsers,
  IconShieldHalf,
  IconShieldLock,
  IconTrain,
  IconListNumbers,
  IconBox,
  IconLogout,
  IconChevronRight,
  IconLayoutDashboard,
  IconClipboardList,
  IconBell,
  IconFileSpreadsheet,
  IconCamera,
  IconX,
} from "@tabler/icons-react";
import { apiFetch } from "@/lib/client";
import { useVisiblePoll } from "@/lib/use-poll";
import type { PendingCounts } from "@/lib/pending";
import { NetworkBanner } from "./NetworkBanner";
import { UserProvider, type ClientUser } from "./UserContext";
import { PushAutoHeal } from "./PushAutoHeal";
import { NOTIFICATIONS_UI_ENABLED } from "@/lib/features";
import { useI18n } from "./I18nProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { Logo } from "./Logo";
import { LogoCap, MenuSnow } from "./NewYear";
import { pickName } from "@/lib/i18n/translations";
import { revealDelay, prefersReducedMotion } from "@/lib/anim";
import { BASE_PAGES, pageVisible } from "@/lib/permissions";

const ICONS: Record<string, React.ReactNode> = {
  dashboard: <IconLayoutDashboard size={20} />,
  "my-stages": <IconClipboardList size={20} />,
  notifications: <IconBell size={20} />,
  users: <IconUsers size={20} />,
  roles: <IconShieldHalf size={20} />,
  "wagon-types": <IconTrain size={20} />,
  stages: <IconListNumbers size={20} />,
  wagons: <IconBox size={20} />,
  hisobot: <IconFileSpreadsheet size={20} />,
  "photo-reports": <IconCamera size={20} />,
  control: <IconShieldLock size={20} />,
};

// Цифры «ждёт вас» в меню. Опрос раз в минуту: дешевле страничного, а
// свежесть до минуты для подсказки в меню достаточна. При переходе между
// страницами перечитываем сразу — человек только что подписал день.
const PENDING_MS = 60_000;

/** Красный кружок с числом — как в мессенджерах. */
function CountDot({ n, label }: { n: number; label: string }) {
  return (
    <Box
      component="span"
      aria-label={label}
      style={{
        minWidth: 22,
        height: 22,
        padding: "0 6px",
        borderRadius: 99,
        background: "#fa5252",
        color: "#fff",
        fontSize: 12,
        fontWeight: 800,
        lineHeight: "22px",
        textAlign: "center",
        flex: "none",
      }}
    >
      {n > 99 ? "99+" : n}
    </Box>
  );
}

export interface NavItem {
  key: string;
  label: string;
  href: string;
}

// ── Меню на телефоне: бургер и панель, выезжающая слева ─────────────────
// Панель всегда лежит готовой за левым краем, открытие лишь двигает её
// (globals.css, .m-nav): Drawer из Mantine собирал меню заново на каждое
// нажатие, и на слабом телефоне это давало паузу и рывок. Поэтому же
// состояние живёт здесь: шапка и страница при открытии не перерисовываются,
// а прокрутку страницы держим отменой жеста, без overflow: hidden.
// Закрывают ✕, тап по тёмному месту, Esc и выбор раздела.
function PhoneMenu({
  items,
  pathname,
  label,
  countOf,
  pendingTotal,
  userName,
  userRole,
}: {
  items: NavItem[];
  pathname: string;
  label: (key: string) => string;
  countOf: (key: string) => number;
  pendingTotal: number;
  userName: string;
  userRole: string;
}) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  const close = useCallback(() => setOpened(false), []);
  const isDesktop = useMediaQuery("(min-width: 48em)");
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const trapRef = useFocusTrap(opened);
  useFocusReturn({ opened });

  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);

  // ушли на другую страницу или экран стал широким — меню закрываем
  useEffect(close, [pathname, isDesktop, close]);

  useEffect(() => {
    const root = rootRef.current;
    if (!opened || !root) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    // прокручивать можно только сам список, и только если он не помещается
    const hold = (e: Event) => {
      const list = listRef.current;
      if (!list?.contains(e.target as Node) || list.scrollHeight <= list.clientHeight) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    root.addEventListener("touchmove", hold, { passive: false });
    root.addEventListener("wheel", hold, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      root.removeEventListener("touchmove", hold);
      root.removeEventListener("wheel", hold);
    };
  }, [opened, close]);

  return (
    <>
      {/* Зона нажатия 44×44 — минимум по Apple HIG. Прежние 28×28 у
          самого верха экрана в standalone-режиме перехватывала
          система, и меню не открывалось именно в «приложении». */}
      <Box hiddenFrom="sm" style={{ position: "relative", flex: "none" }}>
        <Burger
          opened={opened}
          transitionDuration={320}
          onClick={() => setOpened(true)}
          aria-expanded={opened}
          size="md"
          aria-label={
            pendingTotal > 0
              ? `${t("shell.menu")} · ${t("pending.badge", { n: pendingTotal })}`
              : t("shell.menu")
          }
          style={{
            width: 44,
            height: 44,
            position: "relative",
            zIndex: 2,
            flex: "none",
          }}
        />
        {/* на телефоне меню спрятано — точка на бургере говорит, что внутри ждут */}
        {pendingTotal > 0 && (
          <Box
            aria-hidden
            style={{
              position: "absolute",
              top: 6,
              right: 4,
              width: 11,
              height: 11,
              borderRadius: 99,
              background: "#fa5252",
              border: "2px solid #fff",
              zIndex: 3,
              pointerEvents: "none",
            }}
          />
        )}
      </Box>
      <Portal>
        <div ref={rootRef} className="m-nav" data-open={opened || undefined} inert={!opened}>
          <div className="m-nav__shade" onClick={close} />
          <div ref={trapRef} className="m-menu" role="dialog" aria-modal="true" aria-label={t("shell.menu")}>
            <MenuSnow />
            <div className="m-menu__top">
              <div style={{ minWidth: 0 }}>
                <div className="m-menu__name">{userName}</div>
                <div className="m-menu__role">{userRole}</div>
              </div>
              <button type="button" className="m-menu__close" onClick={close} aria-label={t("shell.closeMenu")}>
                <IconX size={22} />
              </button>
            </div>

            <nav ref={listRef} className="m-menu__list">
              {items.map((item) => {
                const active = isActive(item.href);
                const n = countOf(item.key);
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    className="m-menu__item"
                    data-active={active || undefined}
                    aria-current={active ? "page" : undefined}
                    onClick={close}
                  >
                    <span className="m-menu__icon">{ICONS[item.key] ?? <IconBox size={20} />}</span>
                    <span className="m-menu__label">{label(item.key)}</span>
                    {n > 0 && <CountDot n={n} label={t("pending.badge", { n })} />}
                  </Link>
                );
              })}
            </nav>

            <div className="m-menu__foot">{t("shell.copyright")}</div>
          </div>
        </div>
      </Portal>
    </>
  );
}

export function DashboardShell({
  user,
  nav,
  children,
}: {
  user: ClientUser;
  nav: NavItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, lang } = useI18n();

  const [pending, setPending] = useState<PendingCounts>({ stages: 0, photos: 0 });
  const loadPending = useCallback(async () => {
    try {
      setPending(await apiFetch<PendingCounts>("/api/me/pending"));
    } catch {
      // подсказка в меню не стоит отдельной ошибки на экране
    }
  }, []);
  useEffect(() => {
    loadPending();
  }, [pathname, loadPending]);
  useVisiblePoll(loadPending, PENDING_MS);
  const countOf = (key: string) =>
    key === "my-stages" ? pending.stages : key === "photo-reports" ? pending.photos : 0;
  const pendingTotal = pending.stages + pending.photos;

  // ярлык пункта меню: фикс. пункты + секции по ключу
  const navLabel = (key: string) => {
    if (key === "dashboard") return t("shell.home");
    if (key === "my-stages") return t("shell.myStages");
    if (key === "notifications") return t("notif.title");
    if (key === "control") return t("control.title");
    return t(`sections.${key}`);
  };

  // Главная и «Мои этапы» есть у всех, но админ может спрятать их у роли
  // (lib/permissions.ts → BASE_PAGES).
  // Уведомления — личная настройка, права на неё не нужны: пункт есть у всех.
  // Раздел целиком выключается флагом в lib/features.ts.
  const items: NavItem[] = [
    ...BASE_PAGES.filter((p) => pageVisible(user.role, p.key)).map((p) => ({
      key: p.key as string,
      label: "",
      href: p.href as string,
    })),
    ...nav,
    ...(NOTIFICATIONS_UI_ENABLED
      ? [{ key: "notifications", label: "", href: "/dashboard/notifications" }]
      : []),
  ];

  async function logout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    notifications.show({ message: t("shell.loggedOut"), color: "gray" });
    router.replace("/login");
    router.refresh();
  }

  const fullName = [user.lastName, user.firstName, user.middleName]
    .filter(Boolean)
    .join(" ");

  return (
    <UserProvider user={user}>
      {/* чинит подписку на уведомления, если на сервере сменился VAPID-ключ */}
      <PushAutoHeal />
      <AppShell
        header={{ height: 64 }}
        navbar={{
          width: 280,
          breakpoint: "sm",
          collapsed: { mobile: true },
        }}
        // на телефоне поля у края экрана меньше — под контент остаётся ширина
        padding={{ base: "sm", sm: "lg" }}
      >
        <AppShell.Header
          style={{
            // Без backdrop-filter: в установленном PWA на iOS размытие на
            // фиксированной шапке ломает попадание тапа по её содержимому —
            // бургер переставал открываться. Плюс это лишняя работа GPU.
            background: "#ffffff",
            borderBottom: "1px solid var(--mantine-color-gray-2)",
          }}
        >
          <Group h="100%" px={{ base: "xs", sm: "lg" }} justify="space-between" wrap="nowrap">
            <Group gap="sm" wrap="nowrap">
              <PhoneMenu
                items={items}
                pathname={pathname}
                label={navLabel}
                countOf={countOf}
                pendingTotal={pendingTotal}
                userName={fullName}
                userRole={pickName(user.role, lang)}
              />
              <LogoCap><Logo height={40} /></LogoCap>
            </Group>

            <Group gap="sm" wrap="nowrap">
            <LanguageSwitcher />
            <Menu shadow="md" width={220} position="bottom-end">
              <Menu.Target>
                <UnstyledButton>
                  <Group gap="xs">
                    <Avatar
                      src={user.photo || undefined}
                      radius="xl"
                      size={36}
                      color="steel"
                    >
                      {user.firstName?.[0]}
                      {user.lastName?.[0]}
                    </Avatar>
                    <Box visibleFrom="sm">
                      <Text size="sm" fw={600} lh={1.1}>
                        {user.firstName} {user.lastName}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {pickName(user.role, lang)}
                      </Text>
                    </Box>
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>{fullName}</Menu.Label>
                {NOTIFICATIONS_UI_ENABLED && (
                  <Menu.Item
                    component={Link}
                    href="/dashboard/notifications"
                    leftSection={<IconBell size={16} />}
                  >
                    {t("notif.title")}
                  </Menu.Item>
                )}
                <Menu.Item
                  color="red"
                  leftSection={<IconLogout size={16} />}
                  onClick={logout}
                >
                  {t("shell.logout")}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
            </Group>
          </Group>
        </AppShell.Header>

        <AppShell.Navbar
          p="md"
          withBorder={false}
          className="app-navbar"
          style={{
            background: "linear-gradient(185deg, #122c5c 0%, #0d1a38 100%)",
            color: "rgba(255,255,255,0.75)",
          }}
        >
          <MenuSnow />
          <AppShell.Section grow component={ScrollArea}>
            {items.map((item, i) => {
              const active =
                item.href === "/dashboard"
                  ? pathname === "/dashboard"
                  : pathname.startsWith(item.href);
              return (
                <UnstyledButton
                  key={item.key}
                  component={Link}
                  href={item.href}
                  className="reveal-left nudge-x"
                  style={{
                    position: "relative",
                    display: "block",
                    width: "100%",
                    padding: `${rem(11)} ${rem(12)}`,
                    borderRadius: rem(12),
                    marginBottom: rem(6),
                    animationDelay: revealDelay(i),
                    background: active
                      ? "linear-gradient(135deg, rgba(47,102,201,0.35), rgba(34,167,224,0.18))"
                      : "transparent",
                    border: active
                      ? "1px solid rgba(120,170,240,0.35)"
                      : "1px solid transparent",
                    color: active ? "#ffffff" : "rgba(255,255,255,0.78)",
                    boxShadow: active
                      ? "0 8px 20px rgba(6,18,45,0.5)"
                      : "none",
                    transition:
                      "background 150ms ease, color 150ms ease, transform 160ms ease",
                  }}
                >
                  {active && (
                    <span
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 10,
                        bottom: 10,
                        width: 3,
                        borderRadius: 3,
                        background:
                          "linear-gradient(180deg, #4dabf7, #22a7e0)",
                      }}
                    />
                  )}
                  <Group justify="space-between" wrap="nowrap">
                    <Group gap="sm" wrap="nowrap">
                      <Box
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 9,
                          display: "grid",
                          placeItems: "center",
                          background: active
                            ? "linear-gradient(135deg, #2f66c9, #22a7e0)"
                            : "rgba(255,255,255,0.08)",
                          color: active ? "#fff" : "rgba(255,255,255,0.85)",
                        }}
                      >
                        {ICONS[item.key] ?? <IconBox size={20} />}
                      </Box>
                      <Text size="sm" fw={active ? 700 : 500} c="inherit">
                        {navLabel(item.key)}
                      </Text>
                    </Group>
                    {countOf(item.key) > 0 ? (
                      <CountDot
                        n={countOf(item.key)}
                        label={t("pending.badge", { n: countOf(item.key) })}
                      />
                    ) : (
                      active && <IconChevronRight size={16} />
                    )}
                  </Group>
                </UnstyledButton>
              );
            })}
          </AppShell.Section>

          <AppShell.Section>
            <Text size="xs" ta="center" style={{ color: "rgba(255,255,255,0.5)" }}>
              {t("shell.copyright")}
            </Text>
          </AppShell.Section>
        </AppShell.Navbar>

        <AppShell.Main
          style={{
            background:
              "radial-gradient(1000px 600px at 100% 0%, #e9f0fb 0%, #f4f6fb 45%, #f4f6fb 100%)",
          }}
        >
          <NetworkBanner />
          {children}
        </AppShell.Main>
      </AppShell>
    </UserProvider>
  );
}
