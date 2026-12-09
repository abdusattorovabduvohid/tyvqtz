import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { pageVisible } from "@/lib/permissions";
import { getMyStages } from "@/lib/my-stages-data";
import { MyStagesClient } from "./MyStagesClient";

// Данные собираем на сервере и отдаём вместе со страницей: смену начинают
// именно с этого экрана, и лишний поход до серверов здесь заметнее всего.
export const dynamic = "force-dynamic";

export default async function MyStagesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Страницу спрятали у роли — отправляем туда, куда ведёт вход.
  if (!pageVisible(user.role, "my-stages")) redirect("/dashboard");

  return <MyStagesClient initial={await getMyStages(user)} />;
}
