// Появление элементов списка «лесенкой».
//
// Потолок обязателен: без него двадцатый вагон при шаге 70 мс выезжал через
// полторы секунды, а полсотни — через три с половиной. Пользователь читает
// это как «сайт тормозит», хотя данные давно пришли. С потолком лесенка
// видна на первых элементах и заканчивается вместе с ними.
const STEP_MS = 40;
const MAX_MS = 240;

/** Значение для style.animationDelay у i-го элемента списка. */
export function revealDelay(index: number, step = STEP_MS, max = MAX_MS): string {
  return `${Math.min(index * step, max)}ms`;
}

// Карточки списков (.reveal-card) поднимаются с наклоном — шаг крупнее,
// чтобы глаз успел прочитать порядок сверху вниз, но потолок тот же по
// смыслу: к полусекунде лесенка заканчивается.
export const cardDelay = (index: number) => revealDelay(index, 80, 480);

/** Системная настройка «меньше движения». Для анимаций, которые идут из JS. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
