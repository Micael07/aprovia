import { handle, idOf } from "@/server/http";
import { deleteSupplier, saveSupplier } from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, ctx: Ctx) => ({ id: await saveSupplier(await idOf(ctx), await req.json()) }));
export const DELETE = handle(async (_req: Request, ctx: Ctx) => deleteSupplier(await idOf(ctx)));
