-- Create project_costs table (operational costs, with optional monthly recurrence)
CREATE TABLE "project_costs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "description" varchar(255) NOT NULL,
  "amount" numeric(12, 2) NOT NULL,
  "year" integer NOT NULL,
  "month" integer NOT NULL,
  "category" varchar(100),
  "notes" text,
  "is_recurring" boolean DEFAULT false NOT NULL,
  "recurring_id" uuid,
  "created_by" uuid NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "deleted_at" timestamp
);

CREATE INDEX "idx_project_costs_project_period" ON "project_costs" USING btree ("project_id", "year", "month");
CREATE INDEX "idx_project_costs_recurring" ON "project_costs" USING btree ("recurring_id");

CREATE UNIQUE INDEX "idx_project_costs_recurring_period_unique"
  ON "project_costs" ("recurring_id", "year", "month")
  WHERE recurring_id IS NOT NULL;

ALTER TABLE "project_costs"
  ADD CONSTRAINT "project_costs_project_id_projects_id_fk"
  FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "project_costs"
  ADD CONSTRAINT "project_costs_recurring_id_project_costs_id_fk"
  FOREIGN KEY ("recurring_id") REFERENCES "public"."project_costs"("id") ON DELETE set null ON UPDATE no action;

ALTER TABLE "project_costs"
  ADD CONSTRAINT "project_costs_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;

-- Create project_withdrawals table (owner withdrawals/retiradas)
CREATE TABLE "project_withdrawals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "project_id" uuid NOT NULL,
  "description" varchar(255) NOT NULL,
  "amount" numeric(12, 2) NOT NULL,
  "year" integer NOT NULL,
  "month" integer NOT NULL,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX "idx_project_withdrawals_project_period" ON "project_withdrawals" USING btree ("project_id", "year", "month");

ALTER TABLE "project_withdrawals"
  ADD CONSTRAINT "project_withdrawals_project_id_projects_id_fk"
  FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;

ALTER TABLE "project_withdrawals"
  ADD CONSTRAINT "project_withdrawals_created_by_users_id_fk"
  FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;
