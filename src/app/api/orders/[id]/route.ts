import { handle, idOf } from "@/server/http";
import { updateOrder } from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  await updateOrder(await idOf(ctx), await req.json());
  return { ok: true };
});
