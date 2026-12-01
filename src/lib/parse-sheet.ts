import { normalizeText } from "./intelligence";
import { parseNumberBR } from "./format";

export interface SheetRequest {
  sapNumber: string;
  title: string;
  requestDate?: string;
  requester: string;
  sector: string;
  type: string;
  items: { code: string; description: string; qty: number; unit: string; notes: string }[];
}

type Col = "sc" | "date" | "desc" | "item" | "code" | "qty" | "unit" | "title" | "requester" | "sector" | "type" | "notes";

const NAMES: Record<Col, string[]> = {
  sc: ["sc", "n sc", "no sc", "numero sc", "numero da sc", "n da sc", "solicitacao", "solicitacao de compra", "n solicitacao", "numero da solicitacao", "docnum", "documento", "numero"],
  date: ["data", "data da solicitacao", "data sc", "data da sc", "data do documento", "data de criacao", "dt"],
  desc: ["descricao", "descricao do item", "descricao do material", "texto breve", "denominacao", "produto", "material"],
  item: ["item"],
  code: ["codigo", "cod", "cod item", "codigo do item", "codigo do material", "n do item"],
  qty: ["quantidade", "qtd", "qtde", "quant", "qte"],
  unit: ["unidade de medida", "unidade", "um", "un", "unid", "und", "u m"],
  title: ["titulo", "assunto", "objeto", "finalidade"],
  requester: ["solicitante", "requisitante"],
  sector: ["setor", "departamento", "area"],
  type: ["tipo", "tipo de solicitacao"],
  notes: ["observacao", "observacoes", "obs"],
};

function role(cell: string): Col | null {
  const n = normalizeText(cell);
  if (!n) return null;
  for (const [k, list] of Object.entries(NAMES) as [Col, string[]][]) if (list.includes(n)) return k;
  return null;
}

/** "25/12/2026", "2026-12-25", "25-12-26" → "2026-12-25" */
export function toISODate(v: string): string | undefined {
  const s = v.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return undefined;
}

/**
 * Lê uma planilha com uma linha por item: SC, data, item, quantidade, unidade de medida
 * (e, se existirem, código, título, solicitante, setor, tipo). Devolve null se não achar o cabeçalho.
 */
export function parseScSheet(rows: string[][]): { requests: SheetRequest[]; warnings: string[] } | null {
  let h = -1;
  let map: Partial<Record<Col, number>> = {};
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const m: Partial<Record<Col, number>> = {};
    rows[r].forEach((c, i) => {
      const k = role(c);
      if (k && m[k] === undefined) m[k] = i;
    });
    if (m.sc !== undefined && (m.desc !== undefined || m.item !== undefined) && m.qty !== undefined) {
      h = r;
      map = m;
      break;
    }
  }
  if (h < 0) return null;

  // "Item" sozinho é a descrição; com "Descrição" ao lado, "Item" é só o nº da linha
  const descCol = map.desc ?? map.item!;
  const warnings: string[] = [];
  const byNum = new Map<string, SheetRequest>();
  const get = (cells: string[], c?: number) => (c === undefined ? "" : (cells[c] ?? "").trim());

  for (let r = h + 1; r < rows.length; r++) {
    const cells = rows[r];
    const sc = get(cells, map.sc).replace(/\.0+$/, "").replace(/\D/g, "");
    const description = get(cells, descCol);
    if (!sc && !description) continue;
    if (!sc || !description) {
      warnings.push(`Linha ${r + 1} ignorada: falta ${!sc ? "o número da SC" : "o item"}.`);
      continue;
    }
    let req = byNum.get(sc);
    if (!req) {
      req = {
        sapNumber: sc,
        title: get(cells, map.title),
        requestDate: toISODate(get(cells, map.date)),
        requester: get(cells, map.requester),
        sector: get(cells, map.sector),
        type: get(cells, map.type),
        items: [],
      };
      byNum.set(sc, req);
    }
    if (!req.requestDate) req.requestDate = toISODate(get(cells, map.date));
    req.items.push({
      code: get(cells, map.code),
      description,
      qty: parseNumberBR(get(cells, map.qty)) || 1,
      unit: (get(cells, map.unit) || "un").toLowerCase().slice(0, 12),
      notes: get(cells, map.notes),
    });
  }
  const requests = [...byNum.values()];
  for (const q of requests) {
    if (!q.title) q.title = q.items.length > 1 ? `${q.items[0].description} e mais ${q.items.length - 1}` : q.items[0].description;
    q.title = q.title.slice(0, 90);
  }
  return { requests, warnings };
}
