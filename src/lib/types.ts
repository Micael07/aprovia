export const STAGES = [
  "Recebida",
  "Itens",
  "Cotação",
  "Comparativo",
  "Aprovação",
  "Adiantamento",
  "Pedido",
  "Arquivada",
] as const;

export const FOLDERS = [
  { code: "01", name: "01 · Solicitação" },
  { code: "02", name: "02 · Anexos recebidos" },
  { code: "03", name: "03 · Cotações enviadas" },
  { code: "04", name: "04 · Propostas recebidas" },
  { code: "05", name: "05 · Comparativo" },
  { code: "06", name: "06 · Aprovação" },
  { code: "07", name: "07 · Adiantamento" },
  { code: "08", name: "08 · Pedido" },
  { code: "09", name: "09 · Comprovantes" },
  { code: "10", name: "10 · Encerramento" },
] as const;

export const REQUEST_TYPES = ["Material", "Serviço", "Material + Serviço", "Locação", "Outro"] as const;

export interface ItemDTO {
  id: number;
  line: number;
  code: string;
  description: string;
  qty: number;
  unit: string;
  notes: string;
  category: string;
  estUnitPrice: number;
  lastPrice: number | null;
  lastSupplier: string | null;
  selectedQuotationId: number | null;
}

export interface ResponseDTO {
  itemId: number;
  attends: boolean;
  unitPrice: number;
  brand: string;
  notes: string;
}

export interface FileRefDTO {
  id: number;
  fileName: string;
  category: string;
  size: number;
}

export interface QuotationDTO {
  id: number;
  supplierId: number;
  supplierName: string;
  token: string;
  sendEmail: boolean;
  sendWhatsapp: boolean;
  emailStatus: string | null;
  emailError: string | null;
  emailSentAt: string | null;
  whatsappStatus: string | null;
  whatsappError: string | null;
  whatsappSentAt: string | null;
  viewedAt: string | null;
  respondedAt: string | null;
  declinedAt: string | null;
  remindedAt: string | null;
  reminderCount: number;
  deadline: string | null;
  note: string;
  deliveryDays: number | null;
  paymentDays: number | null;
  paymentTerms: string;
  freightType: string;
  freightCost: number;
  validityDays: number | null;
  supplierNotes: string;
  enteredBy: string | null;
  responses: ResponseDTO[];
  files: FileRefDTO[];
}

export interface OrderDTO {
  id: number;
  supplierId: number;
  supplierName: string;
  poNumber: string;
  total: number;
  issuedAt: string | null;
  sentAt: string | null;
  notes: string;
}

export interface SuggestionDTO {
  supplierId: number;
  score: number;
  reasons: string[];
}

export interface RequestDTO {
  id: number;
  sapNumber: string;
  sapDocEntry: number | null;
  title: string;
  type: string;
  requester: string;
  sector: string;
  requestDate: string;
  notes: string;
  stage: number;
  refBudget: number;
  deadline: string | null;
  quotationSentAt: string | null;
  compareOpenedAt: string | null;
  mode: "single" | "item" | null;
  selectedSupplierId: number | null;
  justification: string;
  submittedAt: string | null;
  approvalStatus: string | null;
  approvalNotes: string;
  approvedAt: string | null;
  advanceRequired: boolean;
  advanceAmount: number;
  advanceStatus: string | null;
  advancePaidAt: string | null;
  referenceTotal: number;
  negotiatedTotal: number;
  saving: number;
  archivedAt: string | null;
  createdAt: string;
  items: ItemDTO[];
  quotations: QuotationDTO[];
  orders: OrderDTO[];
  docCounts: Record<string, number>;
  suggested: SuggestionDTO[];
  histReference: number;
  lastActivityAt: string | null;
}

export interface SupplierDTO {
  id: number;
  name: string;
  categories: string[];
  email: string;
  whatsapp: string;
  contactName: string;
  cnpj: string;
  paymentDaysDefault: number;
  active: boolean;
  docs: { id: number; category: string; fileName: string; expiresAt: string | null }[];
  invited: number;
  responded: number;
  won: number;
}

export interface CompanyDocDTO {
  id: number;
  scope: string;
  category: string;
  fileName: string;
  size: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface EventDTO {
  id: number;
  requestId: number;
  sapNumber?: string;
  type: string;
  title: string;
  detail: string;
  actor: string;
  createdAt: string;
}

export interface SettingsDTO {
  buyerName: string;
  companyName: string;
  buyerEmail: string;
  financeEmail: string;
  defaultDeadlineDays: number;
  weights: { price: number; delivery: number; payment: number };
  templates: {
    emailSubject: string;
    emailBody: string;
    whatsapp: string;
    reminderWhatsapp: string;
  };
}

export interface IntegrationsDTO {
  email: { configured: boolean; from: string };
  whatsapp: { configured: boolean; provider: string | null };
  sap: { configured: boolean; mode: string };
  appUrl: string;
  authEnabled: boolean;
}

export interface StateDTO {
  requests: RequestDTO[];
  suppliers: SupplierDTO[];
  docs: CompanyDocDTO[];
  events: EventDTO[];
  settings: SettingsDTO;
  integrations: IntegrationsDTO;
  now: string;
  today: string;
}

export const DEFAULT_SETTINGS: SettingsDTO = {
  buyerName: "Compras",
  companyName: "Tecmar Transporte",
  buyerEmail: "",
  financeEmail: "",
  defaultDeadlineDays: 3,
  weights: { price: 50, delivery: 30, payment: 20 },
  templates: {
    emailSubject: "Cotação {sc} · {titulo} · resposta até {prazo}",
    emailBody:
      "Olá, {contato}!\n\nA {empresa} está cotando a solicitação {sc} — {titulo}.\n\nItens:\n{itens}\n\nPara responder, abra o link abaixo e informe preço, prazo de entrega e condição de pagamento (pode cotar só os itens que atende). O link também traz os anexos da solicitação.\n\n{link}\n\nPrazo para resposta: {prazo}.\n{observacao}\nObrigado,\n{comprador} · Compras · {empresa}",
    whatsapp:
      "Olá, {contato}! Aqui é {comprador}, de Compras da {empresa}.\nCotação {sc} — {titulo} ({n_itens} itens). Resposta até {prazo}.\nPreencha o preço pelo link: {link}",
    reminderWhatsapp:
      "Olá, {contato}! Passando para lembrar da cotação {sc} — {titulo}. O prazo é {prazo}.\nPreencha pelo link: {link}",
  },
};
