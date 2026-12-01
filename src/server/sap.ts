import { sapConfigured } from "./config";

export interface SapRequest {
  docEntry: number;
  docNumber: string;
  requestDate: string;
  requester: string;
  sector: string;
  type: string;
  comments: string;
  lines: { code: string; description: string; qty: number; unit: string; notes: string }[];
}

/**
 * Conector SAP Business One (Service Layer).
 * Lê a solicitação de compra pelo número (DocNum) e devolve itens, solicitante, setor, data e tipo.
 * Sem credenciais configuradas, o app trabalha em modo manual (colar itens do SAP).
 */
class SapSession {
  private cookie = "";
  private base = (process.env.SAP_B1_URL || "").replace(/\/+$/, "");

  private async raw(path: string, init: RequestInit = {}) {
    const prev = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    if (process.env.SAP_B1_INSECURE_TLS === "true") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 25000);
      try {
        return await fetch(`${this.base}${path}`, {
          ...init,
          headers: { "Content-Type": "application/json", ...(this.cookie ? { Cookie: this.cookie } : {}), ...(init.headers ?? {}) },
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(t);
      }
    } finally {
      if (prev === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = prev;
    }
  }

  async login() {
    const res = await this.raw("/Login", {
      method: "POST",
      body: JSON.stringify({
        CompanyDB: process.env.SAP_B1_COMPANY_DB,
        UserName: process.env.SAP_B1_USER,
        Password: process.env.SAP_B1_PASSWORD,
      }),
    });
    if (!res.ok) throw new Error(`Login no SAP falhou (HTTP ${res.status})`);
    const set = res.headers.getSetCookie?.() ?? [];
    this.cookie = set.map((c) => c.split(";")[0]).join("; ");
    if (!this.cookie) throw new Error("O SAP não devolveu sessão");
  }

  async get<T>(path: string): Promise<T> {
    const res = await this.raw(path);
    if (!res.ok) throw new Error(`SAP respondeu HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  async logout() {
    try {
      await this.raw("/Logout", { method: "POST" });
    } catch {
      /* ignora */
    }
  }
}

interface B1Line {
  ItemCode?: string;
  ItemDescription?: string;
  Quantity?: number;
  MeasureUnit?: string;
  UoMCode?: string;
  FreeText?: string;
}
interface B1Request {
  DocEntry: number;
  DocNum: number;
  DocDate?: string;
  RequriedDate?: string;
  Requester?: string;
  RequesterName?: string;
  RequesterBranch?: number | string;
  RequesterDepartment?: number | string;
  DocType?: string;
  Comments?: string;
  DocumentLines?: B1Line[];
}

export function mapB1Request(r: B1Request, departments: Map<string, string> = new Map()): SapRequest {
  const dept = r.RequesterDepartment != null ? String(r.RequesterDepartment) : "";
  return {
    docEntry: r.DocEntry,
    docNumber: String(r.DocNum),
    requestDate: (r.DocDate || "").slice(0, 10),
    requester: r.RequesterName || r.Requester || "",
    sector: departments.get(dept) || (dept && dept !== "-1" ? dept : ""),
    type: r.DocType === "dDocument_Service" ? "Serviço" : "Material",
    comments: r.Comments || "",
    lines: (r.DocumentLines ?? []).map((l) => ({
      code: l.ItemCode || "",
      description: l.ItemDescription || "",
      qty: Number(l.Quantity) || 1,
      unit: (l.MeasureUnit || l.UoMCode || "un").toLowerCase(),
      notes: l.FreeText || "",
    })),
  };
}

/** Busca várias solicitações pelo número. Lança erro claro se o SAP não estiver configurado. */
export async function fetchSapRequests(numbers: string[]): Promise<{ found: SapRequest[]; missing: string[] }> {
  if (!sapConfigured()) throw new Error("SAP não configurado");
  const s = new SapSession();
  await s.login();
  try {
    let departments = new Map<string, string>();
    try {
      const d = await s.get<{ value: { Code: number; Name: string }[] }>("/Departments?$select=Code,Name");
      departments = new Map(d.value.map((x) => [String(x.Code), x.Name]));
    } catch {
      /* setor fica com o código */
    }
    const found: SapRequest[] = [];
    const missing: string[] = [];
    for (const n of numbers) {
      const safe = String(n).replace(/\D/g, "");
      if (!safe) continue;
      const res = await s.get<{ value: B1Request[] }>(`/PurchaseRequests?$filter=DocNum eq ${safe}`);
      if (res.value[0]) found.push(mapB1Request(res.value[0], departments));
      else missing.push(n);
    }
    return { found, missing };
  } finally {
    await s.logout();
  }
}

export async function testSapConnection(): Promise<{ ok: boolean; message: string }> {
  if (!sapConfigured()) return { ok: false, message: "SAP não configurado (variáveis SAP_B1_*)." };
  try {
    const s = new SapSession();
    await s.login();
    await s.logout();
    return { ok: true, message: "Conectado ao SAP Business One (Service Layer)." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}
