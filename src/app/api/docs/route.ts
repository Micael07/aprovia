import { handle } from "@/server/http";
import { addUploadedFile, HttpError } from "@/server/service";

// Documentos da empresa, modelos (memorial) e documentos de fornecedores
export const POST = handle(async (req: Request) => {
  const form = await req.formData();
  const scope = String(form.get("scope"));
  if (!["COMPANY", "TEMPLATE", "SUPPLIER"].includes(scope)) throw new HttpError(400, "Escopo inválido");
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Nenhum arquivo");
  const id = await addUploadedFile({
    file,
    scope: scope as "COMPANY" | "TEMPLATE" | "SUPPLIER",
    supplierId: form.get("supplierId") ? Number(form.get("supplierId")) : null,
    category: String(form.get("category") ?? ""),
    expiresAt: String(form.get("expiresAt") ?? "") || null,
  });
  return { id };
});
