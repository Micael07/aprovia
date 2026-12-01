import { eq } from "drizzle-orm";
import { db } from "@/db";
import { documents } from "@/db/schema";
import { handle, idOf, fileResponse } from "@/server/http";
import { HttpError } from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const [d] = await db.select().from(documents).where(eq(documents.id, await idOf(ctx)));
  if (!d) throw new HttpError(404, "Arquivo não encontrado");
  return fileResponse(d.data, d.fileName, d.mimeType);
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await db.delete(documents).where(eq(documents.id, await idOf(ctx)));
  return { ok: true };
});
