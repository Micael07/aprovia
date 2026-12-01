import { handle, idOf } from "@/server/http";
import { addUploadedFile, HttpError } from "@/server/service";
import { listRequestDocs } from "@/server/data";
import { FOLDERS } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_req: Request, ctx: Ctx) => ({ docs: await listRequestDocs(await idOf(ctx)) }));

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const form = await req.formData();
  const folder = String(form.get("folder") ?? "02");
  if (!FOLDERS.some((f) => f.code === folder)) throw new HttpError(400, "Pasta inválida");
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) throw new HttpError(400, "Nenhum arquivo");
  for (const file of files) {
    await addUploadedFile({ file, scope: "REQUEST", folder, requestId: id, category: FOLDERS.find((f) => f.code === folder)!.name.slice(5) });
  }
  return { ok: true, count: files.length };
});
