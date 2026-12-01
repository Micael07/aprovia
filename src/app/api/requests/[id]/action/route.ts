import { handle, idOf, originOf } from "@/server/http";
import * as svc from "@/server/service";

type Ctx = { params: Promise<{ id: string }> };

export const POST = handle(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const ct = req.headers.get("content-type") || "";
  let b: Record<string, unknown>;
  let file: File | null = null;
  if (ct.includes("multipart/form-data")) {
    const f = await req.formData();
    b = Object.fromEntries([...f.entries()].filter(([, v]) => typeof v === "string"));
    const x = f.get("file");
    file = x instanceof File ? x : null;
  } else b = await req.json();
  const origin = originOf(req);

  switch (b.action) {
    case "sap-fetch":
      await svc.importFromSap(id);
      return { ok: true };
    case "send":
      return svc.sendQuotations(id, b as unknown as Parameters<typeof svc.sendQuotations>[1], origin);
    case "manual-sent":
      return { stage: await svc.markManualSent(Number(b.quotationId), b.channel === "email" ? "email" : "whatsapp") };
    case "remind":
      return { results: await svc.sendReminders(id, origin, Array.isArray(b.quotationIds) ? (b.quotationIds as number[]) : undefined) };
    case "close":
      return { stage: await svc.closeQuotation(id) };
    case "extend":
      return { stage: await svc.extendDeadline(id, String(b.deadline)) };
    case "selection":
      await svc.saveSelection(id, b as unknown as Parameters<typeof svc.saveSelection>[1]);
      return { ok: true };
    case "submit":
      return { stage: await svc.submitForApproval(id, { justification: b.justification as string | undefined, allowIncomplete: Boolean(b.allowIncomplete) }) };
    case "approval":
      return { stage: await svc.registerApproval(id, b.result === "devolvida" ? "devolvida" : "aprovada", String(b.notes ?? ""), file) };
    case "advance":
      return { stage: await svc.advanceAction(id, b.step as "solicitar" | "pagar" | "reabrir", b.amount === undefined ? undefined : Number(b.amount)) };
    case "archive":
      return { stage: await svc.archiveRequest(id) };
    default:
      throw new svc.HttpError(400, "Ação desconhecida");
  }
});
