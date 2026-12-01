import { eq } from "drizzle-orm";
import { db } from "@/db";
import { documents, quotations } from "@/db/schema";
import { handle, fileResponse } from "@/server/http";
import { HttpError } from "@/server/service";

type Ctx = { params: Promise<{ token: string; docId: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const { token, docId } = await ctx.params;
  const [q] = await db.select().from(quotations).where(eq(quotations.token, token));
  const id = Number(docId);
  if (!q || !q.attachmentIds.includes(id)) throw new HttpError(404, "Arquivo não encontrado");
  const [d] = await db.select().from(documents).where(eq(documents.id, id));
  if (!d) throw new HttpError(404, "Arquivo não encontrado");
  return fileResponse(d.data, d.fileName, d.mimeType);
});
