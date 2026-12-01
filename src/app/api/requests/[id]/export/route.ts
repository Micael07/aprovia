import { handle, idOf, fileResponse } from "@/server/http";
import { loadRequests } from "@/server/data";
import { getSettings } from "@/server/config";
import { buildComparativoXlsx, zipDossier } from "@/server/dossier";
import { HttpError } from "@/server/service";
import { buildJustification } from "@/lib/compare";
import { compareFor } from "@/server/dossier";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (req: Request, ctx: Ctx) => {
  const id = await idOf(ctx);
  const [r] = await loadRequests(id);
  if (!r) throw new HttpError(404, "Solicitação não encontrada");
  const kind = new URL(req.url).searchParams.get("kind");
  const settings = await getSettings();
  if (kind === "zip") {
    const z = await zipDossier(r);
    return fileResponse(z.buffer, z.name, "application/zip");
  }
  // xlsx do comparativo com a justificativa atual (ou a sugerida, antes do envio)
  if (!r.justification) {
    const cmp = compareFor(r, settings);
    r.justification = buildJustification({ sapNumber: r.sapNumber, title: r.title, requester: r.requester, sector: r.sector, cmp, weights: settings.weights, items: r.items });
  }
  const buf = await buildComparativoXlsx(r, settings);
  return fileResponse(buf, `Comparativo_SC${r.sapNumber}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
});
