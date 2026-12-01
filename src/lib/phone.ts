/** Normaliza telefone brasileiro para o formato internacional (somente dígitos, com 55). */
export function normalizePhoneBR(raw: string | null | undefined): string {
  const d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  if (d.startsWith("55") && (d.length === 12 || d.length === 13)) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d; // outro país ou formato desconhecido: mantém
}

export function isValidPhone(raw: string | null | undefined): boolean {
  const n = normalizePhoneBR(raw);
  return n.length >= 12 && n.length <= 15;
}
