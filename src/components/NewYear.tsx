"use client";

import "./new-year.css";
import { createContext, use, useMemo, useState } from "react";
import { newYear, type NewYear } from "@/lib/new-year";
import { useI18n } from "./I18nProvider";

// Новогоднее оформление: снег, колпак на логотипе и поезд с номером года на
// вагоне. Картинки (public/ny) отрисованы заранее в Blender, поэтому браузер
// ничего трёхмерного не считает: двигаются только transform и opacity.
// Всё это украшение: клики проходят насквозь, читалка экрана его не видит.

const Ctx = createContext<{ ny: NewYear | null; show: (on: boolean) => void }>({ ny: null, show: () => {} });

/** initial приходит с сервера: включено ли оформление (app/layout.tsx). */
export function NewYearProvider({ initial, children }: { initial: NewYear | null; children: React.ReactNode }) {
  const [ny, setNy] = useState(initial);
  const value = useMemo(() => ({ ny, show: (on: boolean) => setNy(on ? newYear() : null) }), [ny]);
  return <Ctx value={value}>{children}</Ctx>;
}

const useNewYear = () => use(Ctx).ny;

/** Панель контроля: показать или убрать у себя сразу, без перезагрузки. */
export const useShowNewYear = () => use(Ctx).show;

/** Окончание для русского: 1 и 21 день, 2–4 дня, 5–20 дней. Включить могут и за месяц. */
function leftKey(n: number) {
  const a = n % 10, b = n % 100;
  if (a === 1 && b !== 11) return "ny.leftOne";
  return a >= 2 && a <= 4 && (b < 12 || b > 14) ? "ny.leftFew" : "ny.left";
}

const Snow = () => <span className="ny-snow" aria-hidden="true"><i /><i /><i /></span>;

/** Едет влево. Год — текстом: в следующем году картинки менять не надо. */
function Train({ year }: { year: number }) {
  return (
    <span className="ny-train" aria-hidden="true">
      <span className="ny-loco" />
      <span className="ny-coach"><b>{year}</b></span>
      <span className="ny-coach" />
    </span>
  );
}

/** Страница входа: снежный вечер, мимо идёт поезд. */
export function LoginScene() {
  const ny = useNewYear();
  if (!ny) return null;
  return (
    <div className="ny-scene" aria-hidden="true">
      <div className="ny-scene__land" />
      <Snow />
      <div className="ny-scene__run"><Train year={ny.year} /></div>
    </div>
  );
}

/** Главная: сколько дней осталось; мимо всё время идёт поезд. */
export function NewYearBanner() {
  const { t } = useI18n();
  const ny = useNewYear();
  if (!ny) return null;
  const key = ny.days === 0 ? "ny.happy" : ny.days === 1 ? "ny.tomorrow" : leftKey(ny.days);
  return (
    <section className="ny-banner">
      <div className="ny-banner__train"><Train year={ny.year} /></div>
      <Snow />
      <div className="ny-banner__text">
        <b>{t(key, { y: ny.year, n: ny.days })}</b>
        <span>{t("ny.wish")}</span>
      </div>
    </section>
  );
}

/** Снег и ночной лес внизу тёмного меню. */
export function MenuSnow() {
  if (!useNewYear()) return null;
  return <div className="ny-side" aria-hidden="true"><span className="ny-side__land" /><Snow /></div>;
}

/** Колпак на логотипе. */
export function LogoCap({ children }: { children: React.ReactNode }) {
  const ny = useNewYear();
  return <span className="ny-logo">{children}{ny && <span className="ny-cap" aria-hidden="true" />}</span>;
}
