// Каталог разделов и действий для системы прав (RBAC).
// При создании роли админ выбирает, какие секции показывать пользователю
// и какие действия в них разрешить. У суперадмина — все доступы.

export type Action = "view" | "create" | "update" | "delete";

export interface SectionDef {
  key: string;
  label: string;
  description: string;
  // путь в админке (для построения меню)
  href: string;
  // доступные действия в секции
  actions: Action[];
  // false — секция только для прав, пункта меню у неё нет (подписи
  // фотоотчётов: страница у них общая с «photo-reports»)
  menu?: boolean;
}

export const SECTIONS: SectionDef[] = [
  {
    key: "users",
    label: "Пользователи",
    description: "Список и управление пользователями",
    href: "/dashboard/users",
    actions: ["view", "create", "update", "delete"],
  },
  {
    key: "roles",
    label: "Роли",
    description: "Список ролей и настройка доступов",
    href: "/dashboard/roles",
    actions: ["view", "create", "update", "delete"],
  },
  {
    key: "wagon-types",
    label: "Типы вагонов",
    description: "Справочник типов вагонов",
    href: "/dashboard/wagon-types",
    actions: ["view", "create", "update", "delete"],
  },
  {
    key: "stages",
    label: "Этапы",
    description: "Этапы для создания вагонов",
    href: "/dashboard/stages",
    actions: ["view", "create", "update", "delete"],
  },
  {
    key: "wagons",
    label: "Вагоны",
    description: "Создание и ведение вагонов по этапам",
    href: "/dashboard/wagons",
    actions: ["view", "create", "update", "delete"],
  },
  {
    // Складские запасы — отчёт 1С «Проверка запасов». Его только смотрят:
    // данные приходят из 1С, править их на сайте нельзя, поэтому кроме view
    // действий нет.
    key: "hisobot",
    label: "Складские запасы",
    description: "Ежедневная проверка запасов из 1С",
    href: "/dashboard/hisobot",
    actions: ["view"],
  },
  {
    // Фотоотчёты о сделанной работе. view — видеть все отчёты, create —
    // снимать (например, бригадиру). Удалять отчёт может только суперадмин:
    // это доказательство для проверок. Подписи вынесены в две отдельные
    // секции ниже: мастер и СТТК — разные люди, и одного действия «update»
    // на оба шага не хватило бы.
    key: "photo-reports",
    label: "Фотоотчёты",
    description: "Снимок работы камерой и подписи мастера и СТТК",
    href: "/dashboard/photo-reports",
    actions: ["view", "create"],
  },
  {
    key: "photo-master",
    label: "Фотоотчёты: подпись мастера",
    description: "Первая подпись под фотоотчётом",
    href: "/dashboard/photo-reports",
    actions: ["update"],
    menu: false,
  },
  {
    key: "photo-otk",
    label: "Фотоотчёты: подпись СТТК",
    description: "Вторая подпись, после мастера",
    href: "/dashboard/photo-reports",
    actions: ["update"],
    menu: false,
  },
];

export type Permissions = Record<string, Action[]>;

// ─── Базовые страницы ───
// Главная и «Мои этапы» есть у каждой роли без всяких прав. Админ может
// спрятать их у роли — директору, например, нужен только склад, а не
// цеховая кухня. Список спрятанных лежит в том же JSON прав под служебным
// ключом HIDDEN_KEY: отдельная колонка в Role ради двух флажков не нужна, и
// старые роли без этого ключа видят всё, как раньше.
export const BASE_PAGES = [
  { key: "dashboard", href: "/dashboard", label: "shell.home" },
  { key: "my-stages", href: "/dashboard/my-stages", label: "shell.myStages" },
] as const;
export type BasePage = (typeof BASE_PAGES)[number]["key"];
export const HIDDEN_KEY = "_hidden";

const BASE_PAGE_KEYS: readonly string[] = BASE_PAGES.map((p) => p.key);

function parseJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
  } catch {
    // ignore malformed JSON
  }
  return {};
}

// Права по секциям. Служебные ключи («_hidden») сюда не попадают — иначе
// они выглядели бы как секция без названия.
export function parsePermissions(raw: string | null | undefined): Permissions {
  const out: Permissions = {};
  for (const [k, v] of Object.entries(parseJson(raw))) {
    if (!k.startsWith("_") && Array.isArray(v)) out[k] = v as Action[];
  }
  return out;
}

export function parseHiddenPages(raw: string | null | undefined): BasePage[] {
  const v = parseJson(raw)[HIDDEN_KEY];
  return Array.isArray(v) ? (v.filter((p) => BASE_PAGE_KEYS.includes(p)) as BasePage[]) : [];
}

export interface SessionRole {
  id: string;
  nameUz: string;
  nameRu: string | null;
  isSuperAdmin: boolean;
  permissions: Permissions;
  hiddenPages: BasePage[];
}

type VisibilityRole = Pick<SessionRole, "isSuperAdmin" | "permissions" | "hiddenPages">;

// Видна ли базовая страница. Суперадмину видно всё: спрятать что-то от
// самого себя значило бы потерять дорогу назад.
export function pageVisible(role: Pick<SessionRole, "isSuperAdmin" | "hiddenPages">, page: BasePage): boolean {
  return role.isSuperAdmin || !role.hiddenPages?.includes(page);
}

// Куда вести с «/dashboard»: на главную, если она видна, иначе на первую
// видимую страницу. Если не видно вообще ничего — всё-таки главная, иначе
// человек после входа попадал бы в бесконечную переадресацию.
export function homeHref(role: VisibilityRole): string {
  if (pageVisible(role, "dashboard")) return "/dashboard";
  if (pageVisible(role, "my-stages")) return "/dashboard/my-stages";
  return visibleSections(role)[0]?.href ?? "/dashboard";
}

// Проверка: разрешено ли действие в секции для данной роли.
export function can(
  role: Pick<SessionRole, "isSuperAdmin" | "permissions"> | null | undefined,
  section: string,
  action: Action
): boolean {
  if (!role) return false;
  if (role.isSuperAdmin) return true;
  const allowed = role.permissions?.[section];
  return Array.isArray(allowed) && allowed.includes(action);
}

// Секции, доступные роли хотя бы на просмотр (для построения меню).
export function visibleSections(
  role: Pick<SessionRole, "isSuperAdmin" | "permissions"> | null | undefined
): SectionDef[] {
  if (!role) return [];
  const menu = SECTIONS.filter((s) => s.menu !== false);
  if (role.isSuperAdmin) return menu;
  return menu.filter(
    (s) =>
      can(role, s.key, "view") ||
      // фотоотчёты нужны и тем, кто только снимает или только подписывает:
      // им не обязательно видеть чужие отчёты, но страница нужна
      (s.key === "photo-reports" && canOpenPhotoReports(role))
  );
}

// Есть ли у роли хоть какое-то дело на странице фотоотчётов.
export function canOpenPhotoReports(
  role: Pick<SessionRole, "isSuperAdmin" | "permissions"> | null | undefined
): boolean {
  return (
    can(role, "photo-reports", "view") ||
    can(role, "photo-reports", "create") ||
    can(role, "photo-master", "update") ||
    can(role, "photo-otk", "update")
  );
}
