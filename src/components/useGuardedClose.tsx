"use client";

import { useCallback, useRef } from "react";
import { Text } from "@mantine/core";
import { modals } from "@mantine/modals";
import { useI18n } from "./I18nProvider";

/**
 * Закрытие окна с формой, которое не теряет набранное.
 *
 * Раньше окно «Новый вагон» или «Новый сотрудник» закрывалось от случайного
 * касания мимо него, и всё заполненное пропадало. Теперь касание снаружи окно
 * не закрывает вовсе (closeOnClickOutside={false} у самого Modal), а крестик,
 * Esc и «Отмена» при заполненных полях сначала спрашивают.
 *
 * isDirty — «есть ли что терять»; onClose — настоящее закрытие. После
 * успешного сохранения вызывайте onClose напрямую, без вопроса.
 */
export function useGuardedClose(isDirty: () => boolean, onClose: () => void) {
  const { t } = useI18n();
  // держим свежие функции, чтобы ссылка на close не менялась каждый рендер
  const dirty = useRef(isDirty);
  dirty.current = isDirty;
  const close = useRef(onClose);
  close.current = onClose;

  return useCallback(() => {
    if (!dirty.current()) {
      close.current();
      return;
    }
    modals.openConfirmModal({
      title: t("guard.title"),
      children: <Text size="sm">{t("guard.body")}</Text>,
      labels: { confirm: t("guard.leave"), cancel: t("guard.stay") },
      confirmProps: { color: "red" },
      onConfirm: () => close.current(),
    });
  }, [t]);
}
