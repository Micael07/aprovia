export const money = (n: number | null | undefined, digits = 0) =>
  (Number(n) || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

export const money2 = (n: number | null | undefined) => money(n, 2);

export const APP_TZ = process.env.APP_TZ || process.env.NEXT_PUBLIC_APP_TZ || "America/Manaus";

/** Data (YYYY-MM-DD) de hoje no fuso do app. */
export function todayISO(now = new Date(), tz = APP_TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDaysISO(a: string, b: string): number {
  return Math.round((new Date(`${a}T12:00:00Z`).getTime() - new Date(`${b}T12:00:00Z`).getTime()) / 86400000);
}

/** O prazo vale até o fim do dia informado. */
export function isPastDeadline(deadline: string | null | undefined, now = new Date()): boolean {
  if (!deadline) return false;
  return todayISO(now) > deadline;
}

export function dateBR(iso: string | Date | null | undefined): string {
  if (!iso) return "—";
  if (iso instanceof Date) return iso.toLocaleDateString("pt-BR", { timeZone: APP_TZ });
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export function dateTimeBR(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("pt-BR", {
    timeZone: APP_TZ,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "há 5 min", "ontem" … */
export function ago(d: string | Date | null | undefined, now = new Date()): string {
  if (!d) return "";
  const t = (typeof d === "string" ? new Date(d) : d).getTime();
  const s = Math.max(0, Math.round((now.getTime() - t) / 1000));
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  const days = Math.floor(s / 86400);
  return days === 1 ? "ontem" : `há ${days} dias`;
}

/** Converte "1.234,50", "1234.5", "R$ 12,3" em número. */
export function parseNumberBR(input: unknown): number {
  if (typeof input === "number") return Number.isFinite(input) ? input : 0;
  let s = String(input ?? "").replace(/[^\d.,-]/g, "");
  if (!s) return 0;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // o separador decimal é o que vem por último
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    s = s.replace(",", ".");
  } else if (lastDot > -1) {
    const parts = s.split(".");
    // "1.234" ou "12.345.678" => separador de milhar
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== "0")) {
      s = parts.join("");
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function slugify(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}
