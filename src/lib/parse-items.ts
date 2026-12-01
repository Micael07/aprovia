import { normalizeText } from "./intelligence";
import { parseNumberBR } from "./format";

export interface ParsedItem {
  code: string;
  description: string;
  qty: number;
  unit: string;
  notes: string;
}

const isNumeric = (s: string) => /^-?[\d.,]+$/.test(s.trim()) && /\d/.test(s);
const looksLikeUnit = (s: string) => /^[A-Za-zÀ-ú²³º.\/]{1,8}$/.test(s.trim());

type Role = "code" | "description" | "qty" | "unit" | "notes";
const HEADERS: Record<Role, string[]> = {
  qty: ["quantidade", "qtd", "qtde", "quantity", "qte"],
  unit: ["um", "un", "unid", "unidade", "unidade de medida", "unidade medida", "uom"],
  description: ["descricao", "descricao do item", "descricao do material", "texto breve", "denominacao", "produto", "item", "servico", "material"],
  code: ["codigo", "cod", "n do item", "numero do item", "no do item", "item code", "artigo", "referencia", "sku"],
  notes: ["observacao", "observacoes", "obs", "texto livre", "complemento"],
};

function detectRole(cell: string): Role | null {
  const n = normalizeText(cell);
  if (!n) return null;
  for (const role of ["qty", "unit", "notes", "code", "description"] as Role[]) {
    if (HEADERS[role].includes(n)) return role;
  }
  return null;
}

function splitLine(line: string): string[] {
  const delim = line.includes("\t") ? "\t" : line.includes(";") ? ";" : null;
  const cells = delim ? line.split(delim) : [line];
  const out = cells.map((c) => c.trim());
  while (out.length && out[out.length - 1] === "") out.pop();
  return out;
}

/** Interpreta linhas coladas do SAP, do Excel ou digitadas ("Item;qtd;un"). */
export function parseItemsText(text: string): { items: ParsedItem[]; warnings: string[] } {
  const warnings: string[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/ /g, " "))
    .filter((l) => l.trim());
  if (!lines.length) return { items: [], warnings };

  const rows = lines.map(splitLine);

  // cabeçalho: ao menos duas colunas reconhecidas, uma delas descrição ou quantidade
  let map: Partial<Record<Role, number>> | null = null;
  let start = 0;
  const first = rows[0];
  const roles = first.map(detectRole);
  if (roles.filter(Boolean).length >= 2 && (roles.includes("description") || roles.includes("qty"))) {
    map = {};
    roles.forEach((r, i) => {
      if (r && map![r] === undefined) map![r] = i;
    });
    // "Material" + "Descrição": Material é o código
    const matIdx = first.findIndex((c) => normalizeText(c) === "material");
    if (matIdx > -1 && first.some((c) => ["descricao", "texto breve", "descricao do item"].includes(normalizeText(c)))) {
      map.code = matIdx;
    }
    start = 1;
  }

  const items: ParsedItem[] = [];
  for (let r = start; r < rows.length; r++) {
    const cells = rows[r];
    if (!cells.length) continue;
    let it: ParsedItem | null = null;

    if (map) {
      const get = (role: Role) => (map![role] !== undefined ? (cells[map![role]!] ?? "").trim() : "");
      const description = get("description");
      if (description) {
        it = {
          code: get("code"),
          description,
          qty: map.qty !== undefined ? parseNumberBR(get("qty")) || 1 : 1,
          unit: get("unit") || "un",
          notes: get("notes"),
        };
      }
    } else if (cells.length === 1) {
      // "Cadeira ergonômica 30 un"
      const m = /^(.*?)[\s\-–:]+(\d[\d.,]*)\s*([A-Za-zÀ-ú²³º.\/]{1,8})?$/.exec(cells[0]);
      it = m
        ? { code: "", description: m[1].trim(), qty: parseNumberBR(m[2]) || 1, unit: m[3] || "un", notes: "" }
        : { code: "", description: cells[0], qty: 1, unit: "un", notes: "" };
    } else {
      // posição da quantidade: última célula numérica que não seja a primeira (quando há texto antes)
      let qi = -1;
      for (let i = cells.length - 1; i >= 1; i--) {
        if (isNumeric(cells[i])) {
          qi = i;
          break;
        }
      }
      if (qi === -1) {
        it = { code: "", description: cells.filter(Boolean).join(" — "), qty: 1, unit: "un", notes: "" };
      } else {
        const before = cells.slice(0, qi).filter((c) => c !== "");
        const after = cells.slice(qi + 1).filter((c) => c !== "");
        let code = "";
        let desc = before.join(" ");
        if (before.length >= 2 && /^[A-Za-z0-9._\-\/]+$/.test(before[0]) && /\d/.test(before[0])) {
          code = before[0];
          desc = before.slice(1).join(" ");
        }
        const unit = after[0] && looksLikeUnit(after[0]) ? after[0] : "un";
        const notes = after.slice(unit === after[0] ? 1 : 0).join(" ");
        it = { code, description: desc, qty: parseNumberBR(cells[qi]) || 1, unit, notes };
      }
    }

    if (it && it.description) {
      it.unit = it.unit.toLowerCase().slice(0, 12);
      items.push(it);
    } else if (cells.some(Boolean)) {
      warnings.push(`Linha ${r + 1} ignorada: não encontrei a descrição.`);
    }
  }
  return { items, warnings };
}

export interface ParsedRequestRef {
  sapNumber: string;
  title: string;
}

/** Lista de números de SC: "40851", "40851 - Materiais de Expediente", "40851;Título". */
export function parseRequestRefs(text: string): ParsedRequestRef[] {
  const seen = new Set<string>();
  const out: ParsedRequestRef[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^\D*?(\d{3,})\s*(?:[-–—:;\t]\s*)?(.*)$/.exec(line);
    if (!m) continue;
    const sapNumber = m[1];
    if (seen.has(sapNumber)) continue;
    seen.add(sapNumber);
    out.push({ sapNumber, title: m[2].trim() });
  }
  return out;
}
