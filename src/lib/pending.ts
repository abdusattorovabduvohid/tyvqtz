import type { SessionUser } from "./auth";
import { getMyStages } from "./my-stages-data";
import { photoCaps, waitCount } from "./photo-reports";
import { pageVisible } from "./permissions";

// Сколько дел ждут именно этого человека — для цифр в меню и строки на главной.
//
// Раньше узнать это можно было, только открыв «Мои этапы» и раздел снимков:
// человек заходил на главную, ничего не видел и уходил, а день стоял
// неподписанным.
export interface PendingCounts {
  /** дни этапов на его подписи + вагоны, ждущие его согласования создания */
  stages: number;
  /** фотоотчёты, ждущие его подписи мастера или СТТК */
  photos: number;
}

export async function pendingCounts(user: SessionUser): Promise<PendingCounts> {
  const caps = photoCaps(user.role);
  const [my, photos] = await Promise.all([
    pageVisible(user.role, "my-stages") ? getMyStages(user) : null,
    caps.master || caps.otk ? waitCount(user) : 0,
  ]);
  const stages = my
    ? my.tasks.length +
      my.creations.filter((c) => c.myDecision === "pending" && c.myTurn).length
    : 0;
  return { stages, photos };
}
