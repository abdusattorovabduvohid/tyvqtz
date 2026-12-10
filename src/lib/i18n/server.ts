import { cookies } from "next/headers";
import { DEFAULT_LANG, type Lang } from "./translations";

// Текущий язык из cookie (для серверных компонентов).
export async function getLang(): Promise<Lang> {
  const v = (await cookies()).get("lang")?.value;
  return v === "uz" || v === "ru" ? v : DEFAULT_LANG;
}
