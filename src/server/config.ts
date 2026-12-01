import { db } from "@/db";
import { settings } from "@/db/schema";
import { DEFAULT_SETTINGS, type IntegrationsDTO, type SettingsDTO } from "@/lib/types";

export async function getSettings(): Promise<SettingsDTO> {
  const rows = await db.select().from(settings);
  const saved = (rows.find((r) => r.key === "app")?.value ?? {}) as Partial<SettingsDTO>;
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    weights: { ...DEFAULT_SETTINGS.weights, ...(saved.weights ?? {}) },
    templates: { ...DEFAULT_SETTINGS.templates, ...(saved.templates ?? {}) },
  };
}

export async function saveSettings(patch: Partial<SettingsDTO>): Promise<SettingsDTO> {
  const cur = await getSettings();
  const next: SettingsDTO = {
    ...cur,
    ...patch,
    weights: { ...cur.weights, ...(patch.weights ?? {}) },
    templates: { ...cur.templates, ...(patch.templates ?? {}) },
  };
  await db
    .insert(settings)
    .values({ key: "app", value: next })
    .onConflictDoUpdate({ target: settings.key, set: { value: next } });
  return next;
}

export function appUrl(fallbackOrigin?: string): string {
  const env = (process.env.APP_URL || "").replace(/\/+$/, "");
  return env || (fallbackOrigin ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function whatsappProvider(): "zapi" | "evolution" | "cloud" | null {
  const p = (process.env.WHATSAPP_PROVIDER || "").toLowerCase();
  if (p === "zapi" && process.env.ZAPI_INSTANCE && process.env.ZAPI_TOKEN) return "zapi";
  if (p === "evolution" && process.env.EVOLUTION_URL && process.env.EVOLUTION_INSTANCE && process.env.EVOLUTION_APIKEY) return "evolution";
  if (p === "cloud" && process.env.WA_CLOUD_TOKEN && process.env.WA_CLOUD_PHONE_ID && process.env.WA_CLOUD_TEMPLATE) return "cloud";
  return null;
}

export function emailConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

export function sapConfigured(): boolean {
  return Boolean(process.env.SAP_B1_URL && process.env.SAP_B1_COMPANY_DB && process.env.SAP_B1_USER && process.env.SAP_B1_PASSWORD);
}

export function integrations(fallbackOrigin?: string): IntegrationsDTO {
  return {
    email: { configured: emailConfigured(), from: process.env.SMTP_FROM || "" },
    whatsapp: { configured: whatsappProvider() !== null, provider: whatsappProvider() },
    sap: { configured: sapConfigured(), mode: sapConfigured() ? "Service Layer" : "Manual" },
    appUrl: appUrl(fallbackOrigin),
    authEnabled: Boolean(process.env.APP_PASSWORD),
  };
}
