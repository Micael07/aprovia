import { handle, idOf } from "@/server/http";
import { saveResponse, type ResponsePayload } from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };

// Comprador lança a proposta que recebeu por PDF/WhatsApp/telefone
export const POST = handle(async (req: Request, ctx: Ctx) => {
  await idOf(ctx);
  const form = await req.formData();
  const qid = Number(form.get("quotationId"));
  const payload = JSON.parse(String(form.get("payload") ?? "{}")) as ResponsePayload;
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  return saveResponse(qid, payload, files, "comprador");
});
