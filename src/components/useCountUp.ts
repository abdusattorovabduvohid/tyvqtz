"use client";

import { useEffect, useState } from "react";

const COUNT_UP_MS = 700;

export const calmMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Число «набегает» от нуля. Считаем сами, кадр за кадром: ради одного этого
// эффекта тянуть в бандл анимационную библиотеку не стоит.
//
// Начальное состояние — сразу итог: в серверной разметке стоит настоящее
// число, и до гидратации страница показывает правду, а не ноль.
export function useCountUp(value: number): number {
  const [n, setN] = useState(value);

  useEffect(() => {
    if (calmMotion()) {
      setN(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / COUNT_UP_MS);
      // easeOutCubic — резкий старт, мягкая остановка
      setN(Math.round(value * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return n;
}
