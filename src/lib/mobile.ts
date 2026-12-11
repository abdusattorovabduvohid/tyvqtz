"use client";

import type { CSSProperties } from "react";
import { useMediaQuery } from "@mantine/hooks";

// Та же точка, что у Mantine «sm» и у медиазапросов в globals.css:
// всё, что уже́ 48em, считаем телефоном.
export const MOBILE_QUERY = "(max-width: 48em)";

/** Телефон ли сейчас. До гидратации — false (сервер экрана не знает). */
export function useIsMobile(): boolean {
  return useMediaQuery(MOBILE_QUERY) ?? false;
}

/**
 * Кнопки внизу длинной модалки прилипают к низу окна: на телефоне форма во
 * весь экран, и иначе до «Сохранить» надо докручивать. Отрицательные поля —
 * чтобы полоса шла от края до края поверх отступов тела модалки.
 */
export const stickyModalFooter: CSSProperties = {
  position: "sticky",
  bottom: 0,
  zIndex: 2,
  background: "var(--mantine-color-body)",
  borderTop: "1px solid var(--mantine-color-gray-2)",
  marginTop: "var(--mantine-spacing-lg)",
  marginLeft: "calc(var(--mantine-spacing-md) * -1)",
  marginRight: "calc(var(--mantine-spacing-md) * -1)",
  marginBottom: "calc(var(--mantine-spacing-md) * -1)",
  padding: "var(--mantine-spacing-sm) var(--mantine-spacing-md)",
  // в установленном приложении внизу системная полоса «домой»
  paddingBottom: "calc(var(--mantine-spacing-sm) + env(safe-area-inset-bottom, 0px))",
};
