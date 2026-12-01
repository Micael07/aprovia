CREATE TABLE "documents" (
	"id" serial PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"folder" text,
	"request_id" integer,
	"supplier_id" integer,
	"quotation_id" integer,
	"category" text DEFAULT '' NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text DEFAULT 'application/octet-stream' NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"data" "bytea" NOT NULL,
	"expires_at" text,
	"origin" text DEFAULT 'upload' NOT NULL,
	"created_by" text DEFAULT 'Comprador' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"actor" text DEFAULT 'Sistema' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"line" integer NOT NULL,
	"code" text DEFAULT '' NOT NULL,
	"description" text NOT NULL,
	"qty" double precision DEFAULT 1 NOT NULL,
	"unit" text DEFAULT 'un' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'Geral' NOT NULL,
	"est_unit_price" double precision DEFAULT 0 NOT NULL,
	"last_price" double precision,
	"last_supplier" text,
	"selected_quotation_id" integer
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"supplier_id" integer NOT NULL,
	"po_number" text DEFAULT '' NOT NULL,
	"total" double precision DEFAULT 0 NOT NULL,
	"issued_at" text,
	"sent_at" timestamp,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"item_code" text DEFAULT '' NOT NULL,
	"description" text NOT NULL,
	"category" text DEFAULT 'Geral' NOT NULL,
	"unit" text DEFAULT 'un' NOT NULL,
	"supplier_id" integer,
	"supplier_name" text DEFAULT '' NOT NULL,
	"unit_price" double precision NOT NULL,
	"qty" double precision DEFAULT 1 NOT NULL,
	"purchased_at" text NOT NULL,
	"sap_number" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quotation_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"quotation_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"attends" boolean DEFAULT false NOT NULL,
	"unit_price" double precision DEFAULT 0 NOT NULL,
	"brand" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "qitems_q_item" UNIQUE("quotation_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" serial PRIMARY KEY NOT NULL,
	"request_id" integer NOT NULL,
	"supplier_id" integer NOT NULL,
	"token" text NOT NULL,
	"send_email" boolean DEFAULT true NOT NULL,
	"send_whatsapp" boolean DEFAULT true NOT NULL,
	"email_status" text,
	"email_error" text,
	"email_sent_at" timestamp,
	"whatsapp_status" text,
	"whatsapp_error" text,
	"whatsapp_sent_at" timestamp,
	"viewed_at" timestamp,
	"responded_at" timestamp,
	"declined_at" timestamp,
	"reminded_at" timestamp,
	"reminder_count" integer DEFAULT 0 NOT NULL,
	"deadline" text,
	"note" text DEFAULT '' NOT NULL,
	"delivery_days" integer,
	"payment_days" integer,
	"payment_terms" text DEFAULT '' NOT NULL,
	"freight_type" text DEFAULT 'CIF' NOT NULL,
	"freight_cost" double precision DEFAULT 0 NOT NULL,
	"validity_days" integer,
	"supplier_notes" text DEFAULT '' NOT NULL,
	"attachment_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entered_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "quotations_token_unique" UNIQUE("token"),
	CONSTRAINT "quotations_req_sup" UNIQUE("request_id","supplier_id")
);
--> statement-breakpoint
CREATE TABLE "requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"sap_number" text NOT NULL,
	"sap_doc_entry" integer,
	"title" text DEFAULT '' NOT NULL,
	"type" text DEFAULT 'Material' NOT NULL,
	"requester" text DEFAULT '' NOT NULL,
	"sector" text DEFAULT '' NOT NULL,
	"request_date" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"stage" integer DEFAULT 0 NOT NULL,
	"ref_budget" double precision DEFAULT 0 NOT NULL,
	"deadline" text,
	"quotation_sent_at" timestamp,
	"compare_opened_at" timestamp,
	"mode" text,
	"selected_supplier_id" integer,
	"justification" text DEFAULT '' NOT NULL,
	"submitted_at" timestamp,
	"approval_status" text,
	"approval_notes" text DEFAULT '' NOT NULL,
	"approved_at" timestamp,
	"advance_required" boolean DEFAULT false NOT NULL,
	"advance_amount" double precision DEFAULT 0 NOT NULL,
	"advance_status" text,
	"advance_paid_at" timestamp,
	"reference_total" double precision DEFAULT 0 NOT NULL,
	"negotiated_total" double precision DEFAULT 0 NOT NULL,
	"saving" double precision DEFAULT 0 NOT NULL,
	"archived_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "requests_sap_number_unique" UNIQUE("sap_number")
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "suppliers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"whatsapp" text DEFAULT '' NOT NULL,
	"contact_name" text DEFAULT '' NOT NULL,
	"cnpj" text DEFAULT '' NOT NULL,
	"payment_days_default" integer DEFAULT 28 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_quotation_id_quotations_id_fk" FOREIGN KEY ("quotation_id") REFERENCES "public"."quotations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_request_id_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documents_request_idx" ON "documents" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "documents_scope_idx" ON "documents" USING btree ("scope");--> statement-breakpoint
CREATE INDEX "events_request_idx" ON "events" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "items_request_idx" ON "items" USING btree ("request_id");