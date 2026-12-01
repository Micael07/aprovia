import { handle } from "@/server/http";
import { createRequests, HttpError, type NewRequestInput } from "@/server/service";
import { fetchSapRequests } from "@/server/sap";
import { sapConfigured } from "@/server/config";
import { parseRequestRefs } from "@/lib/parse-items";
import { loadRequests } from "@/server/data";
import ExcelJS from "exceljs";

// Importa números de SC: texto colado, planilha (.xlsx) ou leitura direta no SAP.
export const POST = handle(async (req: Request) => {
  let text = "";
  let useSap = true;
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    useSap = form.get("useSap") !== "false";
    const f = form.get("file");
    if (f instanceof File && f.size) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(Buffer.from(await f.arrayBuffer()) as unknown as ExcelJS.Buffer);
      const lines: string[] = [];
      wb.worksheets[0]?.eachRow((row) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => (v == null ? "" : typeof v === "object" ? String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "") : String(v)));
        // número da SC = primeira célula com 4+ dígitos; título = próxima célula de texto
        const i = vals.findIndex((v) => /^\d{4,}$/.test(v.trim()));
        if (i > -1) lines.push(`${vals[i].trim()} - ${vals.slice(i + 1).find((v) => v.trim() && !/^\d+([.,]\d+)?$/.test(v.trim()))?.trim() ?? ""}`);
      });
      text = lines.join("\n");
    }
    text += "\n" + String(form.get("text") ?? "");
  } else {
    const b = (await req.json()) as { text?: string; useSap?: boolean };
    text = b.text ?? "";
    useSap = b.useSap !== false;
  }
  const refs = parseRequestRefs(text);
  if (!refs.length) throw new HttpError(400, "Não encontrei nenhum número de solicitação.");

  const entries: NewRequestInput[] = refs.map((r) => ({ sapNumber: r.sapNumber, title: r.title }));
  let sapMissing: string[] = [];
  let sapError = "";
  if (useSap && sapConfigured()) {
    try {
      const { found, missing } = await fetchSapRequests(refs.map((r) => r.sapNumber));
      sapMissing = missing;
      for (const s of found) {
        const e = entries.find((x) => x.sapNumber === s.docNumber);
        if (!e) continue;
        Object.assign(e, {
          sapDocEntry: s.docEntry,
          title: e.title || s.comments.slice(0, 80) || `SC ${s.docNumber}`,
          requester: s.requester,
          sector: s.sector,
          type: s.type,
          requestDate: s.requestDate || undefined,
          items: s.lines.map((l) => ({ code: l.code, description: l.description, qty: l.qty, unit: l.unit, notes: l.notes })),
        });
      }
    } catch (e) {
      sapError = e instanceof Error ? e.message : String(e);
    }
  }
  const r = await createRequests(entries);
  const full = await Promise.all(r.created.map((c) => loadRequests(c.id).then((x) => x[0])));
  return { ...r, sapMissing, sapError, withItems: full.filter((x) => x?.items.length).length };
});
