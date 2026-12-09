// Выдаёт новый ключ, с которым заводской сервер присылает отчёт склада из 1С.
//
//   node prisma/set-hisobot-key.mjs C:\путь\к\kalit.txt
//
// Ключ пишется в указанный файл (его кладут на сервер рядом со скриптом
// server/yuborish.ps1), а в базу — только его sha256 (AppSetting
// «hisobot_key_hash»). Старый ключ перестаёт работать сразу: после запуска
// новый kalit.txt нужно переложить на заводской сервер.
//
// Работает с базой из .env (POSTGRES_PRISMA_URL) — то есть с боевой.

import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const out = process.argv[2];
if (!out) {
  console.error("Укажите файл для ключа: node prisma/set-hisobot-key.mjs C:\\hisobot\\kalit.txt");
  process.exit(1);
}

const key = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(key).digest("hex");

const prisma = new PrismaClient();
try {
  await prisma.appSetting.upsert({
    where: { key: "hisobot_key_hash" },
    create: { key: "hisobot_key_hash", value: hash, updatedBy: "set-hisobot-key" },
    update: { value: hash, updatedBy: "set-hisobot-key" },
  });
  // Без перевода строки: скрипт на сервере и так обрежет пробелы, но
  // лишний \n в ключе уже стоил этому проекту отладки (см. db-backup.yml).
  writeFileSync(out, key);
  console.log(`Новый ключ записан в ${out}. Старый больше не действует.`);
} finally {
  await prisma.$disconnect();
}
