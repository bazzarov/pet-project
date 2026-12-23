ALTER TABLE "workspaces" ADD COLUMN IF NOT EXISTS "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "workspaces_is_demo_idx" ON "workspaces" USING btree ("is_demo");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "leads_workspace_closed_idx" ON "leads" USING btree ("workspace_id", "closed_at") WHERE "leads"."closed_at" IS NOT NULL;
