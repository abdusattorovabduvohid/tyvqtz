"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconUpload } from "@tabler/icons-react";
import { apiFetch, errorText } from "@/lib/client";
import { useI18n } from "@/components/I18nProvider";

/** Загрузка «Материального отчёта» 1С; можно выбрать сразу несколько файлов. */
export function MaterialUpload() {
  const { t } = useI18n();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function send(files: File[]) {
    setBusy(true);
    let done = 0;
    // По одному: ошибка в одном файле не должна отменять остальные.
    for (const f of files) {
      try {
        const r = await apiFetch<{ kind: "full" | "period"; count: number }>("/api/hisobot/material", {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "x-file-name": encodeURIComponent(f.name) },
          body: f,
        });
        done++;
        notifications.show({ color: "teal", title: f.name, message: t(`mat.done.${r.kind}`, { n: r.count }) });
      } catch (e) {
        notifications.show({ color: "red", title: f.name, message: errorText(e), autoClose: 10_000 });
      }
    }
    setBusy(false);
    if (done) router.refresh();
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".xlsx"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = ""; // чтобы тот же файл можно было выбрать снова
          if (files.length) void send(files);
        }}
      />
      <Button
        variant="default"
        leftSection={<IconUpload size={16} />}
        loading={busy}
        onClick={() => input.current?.click()}
      >
        {t("mat.upload")}
      </Button>
    </>
  );
}
