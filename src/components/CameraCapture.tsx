"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Badge, Box, Button, Center, Group, Loader, Stack, Text } from "@mantine/core";
import { IconAlertTriangle, IconRefresh, IconSend } from "@tabler/icons-react";
import { apiFetch, showError, RequestError } from "@/lib/client";
import { formatDateTimeWeekday } from "@/lib/format";
import {
  PHOTO_MAX_SIDE,
  THUMB_MAX_SIDE,
  type CaptureTokenResponse,
} from "@/lib/photo-common";
import { useI18n } from "./I18nProvider";
import { prefersReducedMotion } from "@/lib/anim";

// Съёмка фотоотчёта живой камерой страницы.
//
// Сознательно нет <input type="file">: через него телефон предложил бы и
// галерею, а там можно выбрать снимок десятидневной давности. Здесь кадр
// берётся прямо из видеопотока камеры.
//
// Время на штампе — серверное: при открытии камеры сервер выдаёт
// разрешение на съёмку вместе со своим «сейчас», и мы держим поправку к
// часам телефона. Переведённые назад часы ничего не дают.

type Shot = { photo: Blob; thumb: Blob; url: string; kb: number };
type Permit = { token: string; expiresAt: number; offset: number };
type CamError = "denied" | "notfound" | "unsupported" | "failed";

const pad = (n: number) => String(n).padStart(2, "0");

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob"))), "image/jpeg", quality)
  );
}

// Холст с картинкой, вписанной в maxSide по длинной стороне.
function scaled(src: CanvasImageSource, w: number, h: number, maxSide: number): HTMLCanvasElement {
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Полоса со штампом внизу кадра: номер, дата, день недели, время, кто.
function drawStamp(c: HTMLCanvasElement, text: string) {
  const x = c.getContext("2d")!;
  const band = Math.max(30, Math.round(c.height * 0.07));
  x.fillStyle = "rgba(0,0,0,0.62)";
  x.fillRect(0, c.height - band, c.width, band);
  x.fillStyle = "#fff";
  x.font = `700 ${Math.round(band * 0.46)}px Arial, sans-serif`;
  x.textBaseline = "middle";
  const padX = Math.round(band * 0.35);
  x.fillText(text, padX, c.height - band / 2, c.width - padX * 2);
}

export function CameraCapture({
  wagonNumber,
  author,
  onCancel,
  onSent,
}: {
  wagonNumber: string;
  author: string;
  onCancel: () => void;
  onSent: () => void;
}) {
  const { t, lang } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<CamError | null>(null);
  const [permit, setPermit] = useState<Permit | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [shot, setShot] = useState<Shot | null>(null);
  const [sending, setSending] = useState(false);
  // вспышка затвора (счётчик — чтобы каждый снимок перезапускал анимацию)
  // и «улёт» снимка в угол после отправки
  const [flash, setFlash] = useState(0);
  const [flying, setFlying] = useState(false);
  // Второе нажатие, пока React ещё не перерисовал кнопку в «загрузку»,
  // раньше уходило вторым запросом — защёлка срабатывает сразу.
  const sendingRef = useRef(false);

  const fetchPermit = useCallback(async () => {
    try {
      const r = await apiFetch<CaptureTokenResponse>("/api/photo-reports/token", { method: "POST" });
      setPermit({ token: r.token, expiresAt: r.expiresAt, offset: r.serverNow - Date.now() });
    } catch (e) {
      showError(e);
    }
  }, []);

  // Камера + разрешение. Поток обязательно гасим при уходе со страницы:
  // иначе на телефоне горит индикатор камеры и садится батарея.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("unsupported");
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" }, // задняя камера
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => {});
        }
        setReady(true);
      } catch (e) {
        const name = e instanceof DOMException ? e.name : "";
        setError(
          name === "NotAllowedError" || name === "SecurityError"
            ? "denied"
            : name === "NotFoundError" || name === "OverconstrainedError"
              ? "notfound"
              : "failed"
        );
        return;
      }
      if (!cancelled) await fetchPermit();
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    };
  }, [fetchPermit]);

  // обратный отсчёт разрешения
  useEffect(() => {
    if (!permit || shot) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [permit, shot]);

  // превью держим как object URL — его надо отпускать
  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  const left = permit ? Math.max(0, permit.expiresAt - (now + permit.offset)) : 0;
  const expired = Boolean(permit) && left === 0;

  async function shoot() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !permit || expired) return;
    setFlash((n) => n + 1);
    const at = new Date(Date.now() + permit.offset); // серверное «сейчас»
    const photo = scaled(v, v.videoWidth, v.videoHeight, PHOTO_MAX_SIDE);
    drawStamp(photo, `№ ${wagonNumber} · ${formatDateTimeWeekday(at, lang)} · ${author}`);
    // превью — из уже проштампованного кадра, чтобы штамп был виден и в списке
    const thumb = scaled(photo, photo.width, photo.height, THUMB_MAX_SIDE);
    try {
      const [p, th] = await Promise.all([toBlob(photo, 0.72), toBlob(thumb, 0.7)]);
      setShot({ photo: p, thumb: th, url: URL.createObjectURL(p), kb: Math.round((p.size + th.size) / 1024) });
    } catch (e) {
      showError(e);
    }
  }

  async function retake() {
    setShot(null);
    setNow(Date.now());
    // пока смотрели превью, разрешение могло истечь (отсчёт в это время стоял)
    const fresh = permit ? permit.expiresAt - (Date.now() + permit.offset) : 0;
    if (fresh < 15_000) await fetchPermit();
    videoRef.current?.play().catch(() => {});
  }

  async function send() {
    if (!shot || !permit || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const fd = new FormData();
      fd.set("token", permit.token);
      fd.set("wagonNumber", wagonNumber);
      fd.set("photo", shot.photo, "photo.jpg");
      fd.set("thumb", shot.thumb, "thumb.jpg");
      await apiFetch("/api/photo-reports", { method: "POST", body: fd });
      await flyAway();
      onSent();
    } catch (e) {
      // 409 — этот снимок уже принят (первый запрос дошёл, а ответ потерялся
      // в плохой сети). Для человека это успех, а не «ошибка».
      if (e instanceof RequestError && e.status === 409) {
        await flyAway();
        onSent();
      } else showError(e);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  // снимок «улетает» в нижний угол — туда, где он появится в списке
  async function flyAway() {
    if (prefersReducedMotion()) return;
    setFlying(true);
    await new Promise((r) => setTimeout(r, 460));
  }

  const errorText: Record<CamError, string> = {
    denied: t("photo.camDenied"),
    notfound: t("photo.camNotFound"),
    unsupported: t("photo.camUnsupported"),
    failed: t("photo.camFailed"),
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="nowrap">
        <Text fw={800} size="20px" c="#0f1e3d" style={{ wordBreak: "break-all" }}>
          № {wagonNumber}
        </Text>
        {shot ? (
          <Badge color="teal" variant="light" size="lg" style={{ flex: "none" }}>
            {shot.kb} KB
          </Badge>
        ) : (
          permit && (
            <Badge
              color={left < 30_000 ? "red" : "yellow"}
              variant="light"
              size="lg"
              style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}
            >
              {t("photo.permit", { time: `${Math.floor(left / 60_000)}:${pad(Math.floor(left / 1000) % 60)}` })}
            </Badge>
          )
        )}
      </Group>

      <Box
        pos="relative"
        style={{ borderRadius: 14, overflow: "hidden", background: "#000", minHeight: 240 }}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          style={{ display: shot ? "none" : "block", width: "100%", maxHeight: "65vh", objectFit: "contain" }}
        />
        {shot && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={shot.url}
            alt=""
            className={flying ? "shot-fly" : "shot-pop"}
            style={{ display: "block", width: "100%", maxHeight: "65vh", objectFit: "contain" }}
          />
        )}
        {/* видоискатель: уголки рамки, линия горизонта и полоса штампа —
            ровно тот текст, что ляжет на снимок (globals.css, .vf-*) */}
        {ready && !shot && !error && (
          <div className="vf" aria-hidden>
            <span className="vf-corner vf-corner--tl" />
            <span className="vf-corner vf-corner--tr" />
            <span className="vf-corner vf-corner--bl" />
            <span className="vf-corner vf-corner--br" />
            <span className="vf-level" />
            {permit && (
              <span className="vf-stamp">
                № {wagonNumber} · {formatDateTimeWeekday(new Date(now + permit.offset), lang)} · {author}
              </span>
            )}
          </div>
        )}
        {flash > 0 && <span key={flash} className="vf-flash" aria-hidden />}
        {!ready && !error && (
          <Center pos="absolute" inset={0}>
            <Loader color="white" />
          </Center>
        )}
        {error && (
          <Center pos="absolute" inset={0} p="lg">
            <Text c="white" ta="center" size="sm" lh={1.5}>
              {errorText[error]}
            </Text>
          </Center>
        )}
      </Box>

      {expired && !shot && (
        <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={16} />} p="sm">
          <Group justify="space-between" gap="xs">
            <Text size="sm">{t("photo.permitExpired")}</Text>
            <Button size="xs" variant="white" leftSection={<IconRefresh size={14} />} onClick={fetchPermit}>
              {t("photo.permitRenew")}
            </Button>
          </Group>
        </Alert>
      )}

      {shot ? (
        <Group grow>
          <Button variant="default" size="md" leftSection={<IconRefresh size={16} />} onClick={retake} disabled={sending}>
            {t("photo.retake")}
          </Button>
          <Button size="md" leftSection={<IconSend size={16} />} onClick={send} loading={sending}>
            {t("photo.send")}
          </Button>
        </Group>
      ) : (
        <Group justify="space-between" wrap="nowrap">
          {/* miw, а не w: подпись «Bekor qilish» шире 110px в Manrope и резалась */}
          <Button variant="default" onClick={onCancel} miw={110} px="sm">
            {t("common.cancel")}
          </Button>
          {/* затвор: крупная круглая кнопка, как в приложении камеры */}
          <button
            type="button"
            className="shutter"
            aria-label={t("photo.shoot")}
            onClick={shoot}
            disabled={!ready || !permit || expired}
            style={{
              width: 72,
              height: 72,
              borderRadius: "50%",
              border: "5px solid #fff",
              background: "#e9eef8",
              boxShadow: "0 0 0 3px #0f2350",
              cursor: "pointer",
              opacity: !ready || !permit || expired ? 0.4 : 1,
              flex: "none",
            }}
          />
          <Box miw={110} />
        </Group>
      )}

      <Text size="xs" c="dimmed">
        {t("photo.serverTime")}
      </Text>
    </Stack>
  );
}
