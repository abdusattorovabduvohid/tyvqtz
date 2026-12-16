import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { canOpenPhotoReports } from "@/lib/permissions";
import { getPhotoAct } from "@/lib/photo-reports";
import { PhotoActClient } from "./PhotoActClient";

// Акт фотоотчёта — то, что показывают проверке: снимок, вся цепочка подписей
// с ФИО, должностью и временем по Ташкенту, отпечаток SHA-256 и ссылка на
// копию в телеграм-архиве. Страницу можно распечатать или сохранить в PDF.
export const dynamic = "force-dynamic";

export default async function PhotoActPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canOpenPhotoReports(user.role)) redirect("/dashboard");

  const { id } = await params;
  const act = await getPhotoAct(user, id);
  if (!act) notFound();

  return <PhotoActClient act={act} generatedAt={new Date().toISOString()} />;
}
