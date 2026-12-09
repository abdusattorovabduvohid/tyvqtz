import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission, handleError, ApiError } from "@/lib/api";
import { listRoles } from "@/lib/roles-list";
import { permissionsSchema } from "@/lib/api-schemas";

const createSchema = z.object({
  nameUz: z.string().min(2, "Название роли минимум 2 символа"),
  nameRu: z.string().optional().nullable(),
  isSuperAdmin: z.boolean().optional().default(false),
  permissions: permissionsSchema.optional().default({}),
});

export async function GET() {
  try {
    await requirePermission("roles", "view");
    return NextResponse.json({ roles: await listRoles() });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requirePermission("roles", "create");
    const body = await req.json();
    const data = createSchema.parse(body);

    const exists = await prisma.role.findUnique({ where: { nameUz: data.nameUz } });
    if (exists) throw new ApiError(409, "Роль с таким названием уже есть");

    const role = await prisma.role.create({
      data: {
        nameUz: data.nameUz,
        nameRu: data.nameRu || null,
        isSuperAdmin: data.isSuperAdmin ?? false,
        permissions: JSON.stringify(
          data.isSuperAdmin ? {} : data.permissions ?? {}
        ),
      },
    });
    return NextResponse.json({ role }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.errors[0]?.message ?? "Неверные данные" },
        { status: 400 }
      );
    }
    return handleError(err);
  }
}
