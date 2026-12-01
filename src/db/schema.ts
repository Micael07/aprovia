import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  jsonb,
  customType,
  unique,
  index,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  categories: jsonb("categories").$type<string[]>().notNull().default([]),
  email: text("email").notNull().default(""),
  whatsapp: text("whatsapp").notNull().default(""),
  contactName: text("contact_name").notNull().default(""),
  cnpj: text("cnpj").notNull().default(""),
  paymentDaysDefault: integer("payment_days_default").notNull().default(28),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const requests = pgTable("requests", {
  id: serial("id").primaryKey(),
  sapNumber: text("sap_number").notNull().unique(),
  sapDocEntry: integer("sap_doc_entry"),
  title: text("title").notNull().default(""),
  type: text("type").notNull().default("Material"),
  requester: text("requester").notNull().default(""),
  sector: text("sector").notNull().default(""),
  requestDate: text("request_date").notNull(),
  notes: text("notes").notNull().default(""),
  stage: integer("stage").notNull().default(0),

  refBudget: doublePrecision("ref_budget").notNull().default(0),
  deadline: text("deadline"),
  quotationSentAt: timestamp("quotation_sent_at"),
  compareOpenedAt: timestamp("compare_opened_at"),

  mode: text("mode"), // 'single' | 'item'
  selectedSupplierId: integer("selected_supplier_id"),
  justification: text("justification").notNull().default(""),

  submittedAt: timestamp("submitted_at"),
  approvalStatus: text("approval_status"), // pendente | aprovada | devolvida
  approvalNotes: text("approval_notes").notNull().default(""),
  approvedAt: timestamp("approved_at"),

  advanceRequired: boolean("advance_required").notNull().default(false),
  advanceAmount: doublePrecision("advance_amount").notNull().default(0),
  advanceStatus: text("advance_status"), // pendente | solicitado | pago
  advancePaidAt: timestamp("advance_paid_at"),

  referenceTotal: doublePrecision("reference_total").notNull().default(0),
  negotiatedTotal: doublePrecision("negotiated_total").notNull().default(0),
  saving: doublePrecision("saving").notNull().default(0),

  archivedAt: timestamp("archived_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const items = pgTable(
  "items",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    line: integer("line").notNull(),
    code: text("code").notNull().default(""),
    description: text("description").notNull(),
    qty: doublePrecision("qty").notNull().default(1),
    unit: text("unit").notNull().default("un"),
    notes: text("notes").notNull().default(""),
    category: text("category").notNull().default("Geral"),
    estUnitPrice: doublePrecision("est_unit_price").notNull().default(0),
    lastPrice: doublePrecision("last_price"),
    lastSupplier: text("last_supplier"),
    selectedQuotationId: integer("selected_quotation_id"),
  },
  (t) => [index("items_request_idx").on(t.requestId)]
);

export const quotations = pgTable(
  "quotations",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    supplierId: integer("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    token: text("token").notNull().unique(),
    sendEmail: boolean("send_email").notNull().default(true),
    sendWhatsapp: boolean("send_whatsapp").notNull().default(true),
    emailStatus: text("email_status"), // ok | erro | manual
    emailError: text("email_error"),
    emailSentAt: timestamp("email_sent_at"),
    whatsappStatus: text("whatsapp_status"),
    whatsappError: text("whatsapp_error"),
    whatsappSentAt: timestamp("whatsapp_sent_at"),
    viewedAt: timestamp("viewed_at"),
    respondedAt: timestamp("responded_at"),
    declinedAt: timestamp("declined_at"),
    remindedAt: timestamp("reminded_at"),
    reminderCount: integer("reminder_count").notNull().default(0),
    deadline: text("deadline"),
    note: text("note").notNull().default(""),
    deliveryDays: integer("delivery_days"),
    paymentDays: integer("payment_days"),
    paymentTerms: text("payment_terms").notNull().default(""),
    freightType: text("freight_type").notNull().default("CIF"),
    freightCost: doublePrecision("freight_cost").notNull().default(0),
    validityDays: integer("validity_days"),
    supplierNotes: text("supplier_notes").notNull().default(""),
    attachmentIds: jsonb("attachment_ids").$type<number[]>().notNull().default([]),
    enteredBy: text("entered_by"), // 'portal' | 'comprador'
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [unique("quotations_req_sup").on(t.requestId, t.supplierId)]
);

export const quotationItems = pgTable(
  "quotation_items",
  {
    id: serial("id").primaryKey(),
    quotationId: integer("quotation_id")
      .notNull()
      .references(() => quotations.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    attends: boolean("attends").notNull().default(false),
    unitPrice: doublePrecision("unit_price").notNull().default(0),
    brand: text("brand").notNull().default(""),
    notes: text("notes").notNull().default(""),
  },
  (t) => [unique("qitems_q_item").on(t.quotationId, t.itemId)]
);

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id")
    .notNull()
    .references(() => requests.id, { onDelete: "cascade" }),
  supplierId: integer("supplier_id")
    .notNull()
    .references(() => suppliers.id),
  poNumber: text("po_number").notNull().default(""),
  total: doublePrecision("total").notNull().default(0),
  issuedAt: text("issued_at"),
  sentAt: timestamp("sent_at"),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    scope: text("scope").notNull(), // REQUEST | COMPANY | TEMPLATE | SUPPLIER
    folder: text("folder"), // 01..10 (REQUEST)
    requestId: integer("request_id").references(() => requests.id, { onDelete: "cascade" }),
    supplierId: integer("supplier_id"),
    quotationId: integer("quotation_id"),
    category: text("category").notNull().default(""),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull().default("application/octet-stream"),
    size: integer("size").notNull().default(0),
    data: bytea("data").notNull(),
    expiresAt: text("expires_at"),
    origin: text("origin").notNull().default("upload"), // upload | auto | portal
    createdBy: text("created_by").notNull().default("Comprador"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("documents_request_idx").on(t.requestId), index("documents_scope_idx").on(t.scope)]
);

export const events = pgTable(
  "events",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id")
      .notNull()
      .references(() => requests.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    actor: text("actor").notNull().default("Sistema"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("events_request_idx").on(t.requestId)]
);

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});

export const purchaseHistory = pgTable("purchase_history", {
  id: serial("id").primaryKey(),
  itemCode: text("item_code").notNull().default(""),
  description: text("description").notNull(),
  category: text("category").notNull().default("Geral"),
  unit: text("unit").notNull().default("un"),
  supplierId: integer("supplier_id"),
  supplierName: text("supplier_name").notNull().default(""),
  unitPrice: doublePrecision("unit_price").notNull(),
  qty: doublePrecision("qty").notNull().default(1),
  purchasedAt: text("purchased_at").notNull(),
  sapNumber: text("sap_number").notNull().default(""),
});
