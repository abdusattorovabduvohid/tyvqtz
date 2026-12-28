"use client";

import "./new-year.css";
import { useEffect, useState } from "react";
import { newYear, type NewYear } from "@/lib/new-year";
import { useI18n } from "./I18nProvider";

// Новогоднее оформление: снег, еловая гирлянда и поезд с номером года на
// вагонах. Картинки (public/ny) отрисованы заранее в Blender, поэтому браузер
// ничего трёхмерного не считает: двигаются только transform и opacity.
// Всё это украшение: клики проходят насквозь, читалка экрана его не видит.

/** Дату смотрим уже в браузере: страница входа собрана заранее. */
export function useNewYear(): NewYear | null {
  const [ny, setNy] = useState<NewYear | null>(null);
  useEffect(() => setNy(newYear()), []);
  return ny;
}

const Snow = () => <span className="ny-snow" aria-hidden="true"><i /><i /><i /></span>;

/** Едет влево. Номера — текстом: в следующем году картинки менять не надо. */
function Train({ year }: { year: number }) {
  const y = String(year);
  return (
    <span className="ny-train" aria-hidden="true">
      <span className="ny-loco" />
      {[y.slice(0, 2), y.slice(2)].map((n, i) => <span key={i} className="ny-coach"><b>{n}</b></span>)}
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

/** Главная: сколько дней осталось; поезд подъезжает один раз и стоит. */
export function NewYearBanner() {
  const { t } = useI18n();
  const ny = useNewYear();
  if (!ny) return null;
  const key = ny.days === 0 ? "ny.happy" : ny.days === 1 ? "ny.tomorrow" : "ny.left";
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

/** Еловая гирлянда под шапкой; два слоя огоньков разгораются по очереди. */
export function Garland() {
  if (!useNewYear()) return null;
  return <div className="ny-garland" aria-hidden="true"><i /><i /><i /></div>;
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
