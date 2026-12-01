import { handle, idOf } from "@/server/http";
import { deleteRequest, updateRequest } from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  await updateRequest(await idOf(ctx), await req.json());
  return { ok: true };
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await deleteRequest(await idOf(ctx));
  return { ok: true };
});
