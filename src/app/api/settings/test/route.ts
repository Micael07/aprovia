import { handle } from "@/server/http";
import { sendEmail, sendWhatsapp } from "@/server/notify";
import { testSapConnection } from "@/server/sap";
import { getSettings } from "@/server/config";

export const POST = handle(async (req: Request) => {
  const b = (await req.json()) as { kind: "email" | "whatsapp" | "sap"; to?: string };
  const s = await getSettings();
  if (b.kind === "sap") return testSapConnection();
  if (b.kind === "email") {
    const r = await sendEmail({ to: b.to || s.buyerEmail, subject: "Teste do Aprovia", text: "Se você recebeu esta mensagem, o envio de e-mail está funcionando." });
    return { ok: r.ok, message: r.ok ? "E-mail de teste enviado." : r.error };
  }
  const r = await sendWhatsapp({ to: b.to || "", text: "Teste do Aprovia: o envio por WhatsApp está funcionando.", templateParams: ["Teste", "SC 0000 — Teste", "—", "https://exemplo.com"] });
  return { ok: r.ok, message: r.ok ? "WhatsApp de teste enviado." : r.error };
});
