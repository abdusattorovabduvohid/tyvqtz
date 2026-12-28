"use client";

import "./new-year.css";
import { useEffect, useState } from "react";
import { newYear, type NewYear } from "@/lib/new-year";
import { useI18n } from "./I18nProvider";

// Новогоднее оформление: снег, гирлянда и поезд с номером года на вагонах.
// Всё — украшение: клики сквозь него проходят, читалка экрана его не видит.
// Двигаются только transform и opacity — печатать в поля это не мешает.

/** Дату смотрим уже в браузере: страница входа собрана заранее. */
export function useNewYear(): NewYear | null {
  const [ny, setNy] = useState<NewYear | null>(null);
  useEffect(() => setNy(newYear()), []);
  return ny;
}

const BULBS = ["#ff6b6b", "#ffd166", "#51d6a8", "#6cc4ff"];

function Snow() {
  return <span className="ny-snow" aria-hidden="true"><i /><i /><i /></span>;
}

// ─── Поезд ───

const WAGON = 110;
const LOCO = 132;
const GAP = 5;

function Lights({ width, from = 0 }: { width: number; from?: number }) {
  const n = Math.floor(width / 15);
  const dots = Array.from({ length: n }, (_, i) => i);
  const dot = (i: number) => (
    <circle key={i} cx={8 + (i * (width - 16)) / (n - 1)} cy={i % 2 ? 16.5 : 15} r={2.1} fill={BULBS[(i + from) % 4]} />
  );
  return (
    <>
      <g className="ny-blink">{dots.filter((i) => i % 2 === 0).map(dot)}</g>
      <g className="ny-blink ny-blink--b">{dots.filter((i) => i % 2 === 1).map(dot)}</g>
    </>
  );
}

const Wheels = ({ at }: { at: number[] }) => (
  <>{at.map((x) => <circle key={x} cx={x} cy={52} r={5.5} fill="#0a1430" stroke="#8fa9d8" strokeWidth={1.8} />)}</>
);

function Wagon({ x, digit, i }: { x: number; digit: string; i: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect x={-GAP - 1} y={43} width={GAP + 2} height={3} fill="#8fa9d8" />
      <rect y={12} width={WAGON} height={36} rx={5} fill="#2f66c9" />
      <rect y={42} width={WAGON} height={3} fill="#cfe0ff" />
      {[8, 24, 73, 89].map((w) => <rect key={w} x={w} y={22} width={13} height={14} rx={2} fill="#ffd98a" />)}
      <text x={WAGON / 2} y={39} textAnchor="middle" fontSize={26} fontWeight={800} fill="#fff">{digit}</text>
      <path d={`M1 14 Q3 6 14 7 Q30 4 46 7 Q64 4 80 7 Q98 5 ${WAGON - 5} 8 Q${WAGON} 10 ${WAGON - 1} 14 Z`} fill="#f4f8ff" />
      <Lights width={WAGON} from={i} />
      <Wheels at={[17, 31, 79, 93]} />
    </g>
  );
}

/** Едет влево: локомотив первым, на вагонах цифры года. */
export function Train({ year }: { year: number }) {
  const digits = [...String(year)];
  const width = LOCO + digits.length * (WAGON + GAP);
  return (
    <svg className="ny-train" viewBox={`-70 0 ${width + 70} 58`} aria-hidden="true">
      <defs>
        <linearGradient id="ny-beam" x1="1" x2="0">
          <stop offset="0" stopColor="#fff3c4" stopOpacity={0.75} />
          <stop offset="1" stopColor="#fff3c4" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d="M6 35 L-70 24 V58 L6 43 Z" fill="url(#ny-beam)" />
      <path d={`M8 48 Q1 48 3 40 L13 19 Q17 12 27 12 H${LOCO - 5} Q${LOCO} 12 ${LOCO} 17 V48 Z`} fill="#1f4b9c" />
      <path d={`M5 36 L${LOCO} 36 V45 H3 Q2 40 5 36 Z`} fill="#51b98f" />
      <path d="M13 31 L18.5 21 Q20 18.5 23 18.5 H36 V31 Z" fill="#cfe9ff" />
      <rect x={42} y={19} width={11} height={12} rx={2} fill="#ffd98a" />
      <text x={92} y={31} textAnchor="middle" fontSize={13} fontWeight={800} fill="#fff" letterSpacing={0.6}>TYVQTZ</text>
      <path d={`M15 15 Q18 7 30 8 Q50 4 70 7 Q92 4 112 7 Q${LOCO} 6 ${LOCO - 1} 14 Z`} fill="#f4f8ff" />
      <circle cx={8} cy={39} r={3.4} fill="#fff6d6" />
      <Wheels at={[24, 39, 95, 110]} />
      {digits.map((d, i) => <Wagon key={i} i={i} digit={d} x={LOCO + GAP + i * (WAGON + GAP)} />)}
    </svg>
  );
}

// ─── Ёлка ───

function Fir({ lit, className }: { lit?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 80 112" className={className} aria-hidden="true">
      <rect x={35} y={96} width={10} height={14} fill="#3b2a24" />
      <path d="M40 10 L58 40 H50 L66 66 H56 L76 98 H4 L24 66 H14 L30 40 H22 Z" fill={lit ? "#1f6b52" : "#1b3f66"} />
      <path d="M40 10 L49 25 Q44 29 40 25 Q36 29 31 25 Z M22 40 H30 L26 46 Z M58 40 H50 L54 46 Z M14 66 H24 L19 73 Z M66 66 H56 L61 73 Z" fill="#eaf2ff" opacity={lit ? 0.95 : 0.4} />
      {lit && (
        <>
          <path d="M40 0 L42.8 6.6 L50 7.2 L44.5 11.8 L46.3 18.8 L40 15 L33.7 18.8 L35.5 11.8 L30 7.2 L37.2 6.6 Z" fill="#ffd166" />
          <g className="ny-blink">
            {[[34, 36, 0], [46, 52, 1], [28, 60, 2], [52, 80, 3], [22, 88, 0]].map(([x, y, c]) => <circle key={x} cx={x} cy={y} r={3} fill={BULBS[c]} />)}
          </g>
          <g className="ny-blink ny-blink--b">
            {[[44, 34, 3], [35, 50, 1], [54, 62, 0], [36, 76, 2], [42, 90, 1], [64, 91, 2]].map(([x, y, c]) => <circle key={x} cx={x} cy={y} r={3} fill={BULBS[c]} />)}
          </g>
        </>
      )}
    </svg>
  );
}

// ─── Места на сайте ───

/** Страница входа: снежный вечер, мимо идёт поезд. */
export function LoginScene() {
  const ny = useNewYear();
  if (!ny) return null;
  return (
    <div className="ny-scene" aria-hidden="true">
      <Snow />
      <div className="ny-scene__ground">
        <svg viewBox="0 0 1200 120" preserveAspectRatio="none">
          <path d="M0 62 Q180 8 420 46 T820 38 T1200 20 V120 H0 Z" fill="#1d3f7c" />
          <path d="M0 84 Q260 52 560 78 T1200 66 V120 H0 Z" fill="#28508f" />
        </svg>
        <Fir className="ny-fir ny-fir--1" />
        <Fir className="ny-fir ny-fir--2" />
        <Fir className="ny-fir ny-fir--3" />
        <Fir className="ny-fir ny-fir--lit" lit />
      </div>
      <div className="ny-scene__rail"><div className="ny-scene__run"><Train year={ny.year} /></div></div>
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
      <Snow />
      <div className="ny-banner__text">
        <b>{t(key, { y: ny.year, n: ny.days })}</b>
        <span>{t("ny.wish")}</span>
      </div>
      <div className="ny-banner__train"><Train year={ny.year} /></div>
    </section>
  );
}

const TILE = 132;
const garland = (only?: 0 | 1) => {
  const spots = [[16, 9], [33, 12], [50, 9], [82, 9], [99, 12], [116, 9]];
  const bulbs = spots.map(([x, y], i) =>
    only !== undefined && i % 2 !== only ? "" :
      `${only === undefined ? "" : `<circle cx="${x}" cy="${y + 5}" r="6.5" fill="${BULBS[i % 4]}" opacity=".28"/>`}` +
      `<rect x="${x - 1.6}" y="${y - 1}" width="3.2" height="3" fill="#33507f"/>` +
      `<ellipse cx="${x}" cy="${y + 5.4}" rx="3" ry="4.4" fill="${BULBS[i % 4]}"${only === undefined ? ' opacity=".45"' : ""}/>`
  ).join("");
  const wire = only === undefined ? `<path d="M0 1 Q33 21 66 1 Q99 21 132 1" fill="none" stroke="#33507f" stroke-width="1.4"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="24">${wire}${bulbs}</svg>`;
  return { backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` };
};

/** Гирлянда под шапкой сайта. */
export function Garland() {
  if (!useNewYear()) return null;
  return (
    <div className="ny-garland" aria-hidden="true">
      <i style={garland()} /><i style={garland(0)} /><i style={garland(1)} />
    </div>
  );
}

/** Снег и сугроб с ёлками в тёмном меню. */
export function MenuSnow() {
  if (!useNewYear()) return null;
  return (
    <div className="ny-side" aria-hidden="true">
      <Snow />
      <div className="ny-side__ground">
        <Fir className="ny-side__fir" /><Fir className="ny-side__fir" lit /><Fir className="ny-side__fir" />
        <svg viewBox="0 0 280 60" preserveAspectRatio="none">
          <path d="M0 26 Q50 4 112 18 T214 14 T280 22 V60 H0 Z" fill="#28508f" />
        </svg>
      </div>
    </div>
  );
}

/** Шапка на логотипе. */
export function LogoCap({ children }: { children: React.ReactNode }) {
  const ny = useNewYear();
  return (
    <span className="ny-logo">
      {children}
      {ny && (
        <svg className="ny-cap" viewBox="0 0 60 44" aria-hidden="true">
          <path d="M8 34 Q10 8 34 5 Q50 4 55 20 Q46 14 42 18 Q48 26 48 34 Z" fill="#e03a3e" />
          <path d="M34 5 Q50 4 55 20 Q46 14 42 18 Q40 10 34 5 Z" fill="#b92b30" />
          <rect x={3} y={31} width={50} height={11} rx={5.5} fill="#fff" stroke="#d5deee" />
          <circle cx={54} cy={22} r={5.5} fill="#fff" stroke="#d5deee" />
        </svg>
      )}
    </span>
  );
}
