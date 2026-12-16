import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canOpenPhotoReports } from "@/lib/permissions";
import { listPhotoReports, photoCaps, storageSummary, waitCount, wagonSuggestions } from "@/lib/photo-reports";
import { storageConfigured } from "@/lib/storage";
import { PhotoReportsClient, type PhotoTab } from "./PhotoReportsClient";

// Фотоотчёты. Страница одна на всех: бригадир здесь снимает, мастер и
// СТТК подписывают, руководство смотрит. Что кому видно — по правам роли
// (lib/permissions.ts: photo-reports, photo-master, photo-otk).
export const dynamic = "force-dynamic";

export default async function PhotoReportsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canOpenPhotoReports(user.role)) redirect("/dashboard");

  const caps = photoCaps(user.role);
  // С чего открыть: подписывающим — то, что ждёт их подписи; снимающим —
  // новый снимок; остальным — общий список.
  const tab: PhotoTab = caps.master || caps.otk ? "wait" : caps.create ? "new" : "all";

  const [reports, wait, suggestions, storage] = await Promise.all([
    tab === "new" ? Promise.resolve([]) : listPhotoReports(user, tab),
    waitCount(user),
    caps.create ? wagonSuggestions() : Promise.resolve([]),
    // суперадмину — сколько занято в хранилище и подключён ли архив
    user.role.isSuperAdmin ? storageSummary().catch(() => null) : Promise.resolve(null),
  ]);

  const me = [user.lastName, user.firstName?.[0] && `${user.firstName[0]}.`].filter(Boolean).join(" ");

  return (
    <PhotoReportsClient
      caps={caps}
      initialTab={tab}
      initialReports={reports}
      initialWait={wait}
      suggestions={suggestions}
      storageReady={storageConfigured()}
      me={me}
      storage={storage}
    />
  );
}
