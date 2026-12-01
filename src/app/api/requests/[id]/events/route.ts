import { handle, idOf } from "@/server/http";
import { loadEvents } from "@/server/data";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_req: Request, ctx: Ctx) => ({ events: await loadEvents(100, await idOf(ctx)) }));
