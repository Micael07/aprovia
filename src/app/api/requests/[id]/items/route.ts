import { handle, idOf } from "@/server/http";
import { replaceItems } from "@/server/service";
import { parseItemsText } from "@/lib/parse-items";

type Ctx = { params: Promise<{ id: string }> };

// Salva a lista de itens ou interpreta texto colado do SAP/Excel (preview=true só devolve a leitura)
export const PUT = handle(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const b = (await req.json()) as { items?: { code?: string; description: string; qty: number; unit: string; notes?: string }[]; text?: string; preview?: boolean };
  if (b.text !== undefined) {
    const parsed = parseItemsText(b.text);
    if (b.preview) return parsed;
    await replaceItems(id, parsed.items);
    return parsed;
  }
  await replaceItems(id, b.items ?? []);
  return { ok: true };
});
