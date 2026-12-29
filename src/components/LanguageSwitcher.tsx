"use client";

import { startTransition, useEffect, useState } from "react";
import { LANGS, type Lang } from "@/lib/i18n/translations";
import { useI18n } from "./I18nProvider";

// Звёзды узбекского флага: ряды по 3, 4 и 5, выровнены вправо.
const STARS = [3, 4, 5].flatMap((n, row) =>
  Array.from({ length: n }, (_, i) => `M${28 - i * 3.6} ${2.7 + row * 3.5}`)
);

// Флаги рисуем сами: эмодзи-флагов в Windows нет, вместо них буквы «uz».
// Блики и тень поверх — в globals.css (.lang__flag::after).
function Flag({ lang }: { lang: Lang }) {
  return (
    <span className="lang__flag" aria-hidden="true">
      <svg viewBox="0 0 60 40" preserveAspectRatio="xMinYMid slice">
        <path fill="#fff" d="M0 0h60v40H0z" />
        {lang === "uz" ? (
          <>
            <path fill="#0099b5" d="M0 0h60v12.7H0z" />
            <path fill="#1eb53a" d="M0 27.3h60V40H0z" />
            <path fill="#ce1126" d="M0 12.7h60v1.2H0zM0 26.1h60v1.2H0z" />
            <path fill="#fff" d="M9.6 2.2a4.3 4.3 0 1 0 0 8.2 5 5 0 0 1 0-8.2Z" />
            <path
              fill="#fff"
              d={STARS.map((at) => `${at}m0-1.5.35 1.02h1.08l-.87.65.33 1.03-.89-.63-.89.63.33-1.03-.87-.65h1.08z`).join("")}
            />
          </>
        ) : (
          <>
            <path fill="#0039a6" d="M0 13.3h60v13.4H0z" />
            <path fill="#d52b1e" d="M0 26.6h60V40H0z" />
          </>
        )}
      </svg>
    </span>
  );
}

/** Два флага рядом: выбранный яркий и в кольце, второй приглушён (.lang). */
export function LanguageSwitcher({ onDark = false }: { onDark?: boolean }) {
  const { lang, setLang, t } = useI18n();
  // выделение меняется сразу, а перевод всей страницы догоняет следом
  const [pick, setPick] = useState(lang);
  useEffect(() => setPick(lang), [lang]);

  return (
    <div className="lang" role="group" aria-label={t("shell.language")} data-dark={onDark || undefined}>
      {LANGS.map((l) => (
        <button
          key={l.value}
          type="button"
          lang={l.value}
          title={l.label}
          aria-label={l.label}
          aria-pressed={l.value === pick}
          onClick={() => {
            if (l.value === pick) return;
            setPick(l.value);
            startTransition(() => setLang(l.value));
          }}
        >
          <Flag lang={l.value} />
        </button>
      ))}
    </div>
  );
}
