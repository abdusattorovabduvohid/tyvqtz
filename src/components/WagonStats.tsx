"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Card, Text, Box, Tooltip } from "@mantine/core";
import { useI18n } from "./I18nProvider";
import { revealDelay } from "@/lib/anim";
import type { WagonSeries } from "@/lib/dashboard";

export interface WagonStatCounts {
  done: number;
  in_progress: number;
  pending: number;
  blocked: number;
  total: number;
}

const ITEMS = [
  { key: "done", hex: "#0d9488" },
  { key: "in_progress", hex: "#2f66c9" },
  { key: "pending", hex: "#6b7280" },
  { key: "blocked", hex: "#dc2626" },
] as const;

const COUNT_UP_MS = 700;

// Число «набегает» от нуля — оживляет строку при загрузке страницы.
// Считаем сами, кадр за кадром: ради одного этого эффекта тянуть в бандл
// анимационную библиотеку не стоит.
//
// Начальное состояние — сразу итог: в серверной разметке стоит настоящее
// число, и до гидратации панель показывает правду, а не ноль.
function CountUp({ value, color }: { value: number; color: string }) {
  const [n, setN] = useState(value);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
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

  return (
    <Text fw={800} size="26px" c={color} lh={1}>
      {n}
    </Text>
  );
}

// Мини-график за 14 дней под числом. Рисуем «слева направо» через
// clip-path, а не stroke-dashoffset: при preserveAspectRatio="none" линия
// растягивается по ширине плитки, и длина пути у браузеров считается по-разному.
const SPARK_W = 120;
const SPARK_H = 26;
const SPARK_PAD = 3;

function Sparkline({ values, color, delay }: { values: number[]; color: string; delay: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const y = (v: number) =>
    span === 0 ? SPARK_H * 0.6 : SPARK_H - SPARK_PAD - ((v - min) / span) * (SPARK_H - SPARK_PAD * 2);
  const step = SPARK_W / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`);
  const line = `M${pts.join(" L")}`;
  const lastY = y(values[values.length - 1]);

  return (
    <span className="spark" aria-hidden style={{ "--sd": delay } as React.CSSProperties}>
      <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none">
        <path d={`${line} L${SPARK_W},${SPARK_H} L0,${SPARK_H} Z`} fill={color} opacity={0.1} />
        <path
          d={line}
          fill="none"
          stroke={color}
          strokeWidth={1.8}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* точка «сегодня» — отдельным элементом, чтобы не сплющилась в эллипс */}
      <i
        className="spark__now"
        style={{ top: `${(lastY / SPARK_H) * 100}%`, background: color }}
      />
    </span>
  );
}

// Изменение за 14 дней. Цвет — по смыслу: больше готовых — хорошо, больше
// остановленных — плохо; «в работе» и «ожидают» сами по себе не оценка.
function Delta({
  kind,
  from,
  to,
}: {
  kind: (typeof ITEMS)[number]["key"];
  from: number;
  to: number;
}) {
  const { t } = useI18n();
  const d = to - from;
  if (d === 0) return null;
  const good = kind === "done" ? d > 0 : kind === "blocked" ? d < 0 : null;
  const tone = good === null ? "neutral" : good ? "good" : "bad";
  const label = t("home.ws.trend", { from, to });
  return (
    <Tooltip label={label} withArrow>
      <span className={`delta-chip delta-chip--${tone}`} aria-label={label}>
        {d > 0 ? `+${d}` : `\u2212${-d}`}
      </span>
    </Tooltip>
  );
}

export function WagonStats({ counts, series }: { counts: WagonStatCounts; series?: WagonSeries }) {
  const { t } = useI18n();
  const total = counts.total || 0;

  return (
    <Card p={{ base: "sm", sm: "md" }} mb="md">
      {/* компьютер — строка с разделителями, телефон — плитки 2×2
          (.stat-strip в globals.css) */}
      <div className="stat-strip">
        {ITEMS.map((item, i) => (
          <Box
            key={item.key}
            component={Link}
            href={`/dashboard/wagons?status=${item.key}`}
            className={`stat-strip__item reveal-up lift-sm${series ? " stat-strip__item--trend" : ""}`}
            style={{
              textDecoration: "none",
              animationDelay: revealDelay(i),
            }}
          >
            <span className="stat-strip__head">
              <CountUp value={counts[item.key]} color={item.hex} />
              <Text size="sm" c="dimmed">
                {t(`home.ws.${item.key}`)}
              </Text>
              {series && (
                <Delta
                  kind={item.key}
                  from={series[item.key][0] ?? 0}
                  to={counts[item.key]}
                />
              )}
            </span>
            {series && (
              <Sparkline
                values={series[item.key]}
                color={item.hex}
                delay={revealDelay(i, 80, 480)}
              />
            )}
          </Box>
        ))}

        {/* Полоса распределения — занимает остаток строки */}
        {total > 0 && (
          <Box
            className="stat-strip__bar"
            style={{
              display: "flex",
              height: 7,
              borderRadius: 999,
              overflow: "hidden",
              gap: 2,
              background: "var(--mantine-color-gray-1)",
            }}
          >
            {ITEMS.map((item) => {
              const value = counts[item.key];
              if (!value) return null;
              return (
                <Tooltip
                  key={item.key}
                  label={`${t(`home.ws.${item.key}`)}: ${value}`}
                  withArrow
                >
                  <div
                    className="grow-x"
                    style={{
                      background: item.hex,
                      height: "100%",
                      width: `${(value / total) * 100}%`,
                    }}
                  />
                </Tooltip>
              );
            })}
          </Box>
        )}
      </div>
    </Card>
  );
}
