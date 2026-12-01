import { handle } from "@/server/http";
import { saveSupplier } from "@/server/service";

export const POST = handle(async (req: Request) => ({ id: await saveSupplier(null, await req.json()) }));
