-- Helper functions for non-recursive multi-tenant RLS checks
CREATE OR REPLACE FUNCTION public.is_workspace_member(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = auth.uid()
  );
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.has_workspace_role(
  target_workspace_id uuid,
  allowed_roles public.workspace_role[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = auth.uid()
      AND wm.role = ANY(allowed_roles)
  );
$$;
--> statement-breakpoint

-- Enable RLS across all tenant-scoped tables
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pipeline_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.touchpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_spends ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_jobs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint

-- workspaces
CREATE POLICY "workspaces_select_member" ON public.workspaces
  FOR SELECT USING (public.is_workspace_member(id));

CREATE POLICY "workspaces_insert_authenticated" ON public.workspaces
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

CREATE POLICY "workspaces_update_admin" ON public.workspaces
  FOR UPDATE USING (public.has_workspace_role(id, ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE POLICY "workspaces_delete_owner" ON public.workspaces
  FOR DELETE USING (public.has_workspace_role(id, ARRAY['owner']::public.workspace_role[]));
--> statement-breakpoint

-- workspace_members
CREATE POLICY "workspace_members_select_member" ON public.workspace_members
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "workspace_members_insert_admin" ON public.workspace_members
  FOR INSERT WITH CHECK (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE POLICY "workspace_members_update_admin" ON public.workspace_members
  FOR UPDATE USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));

CREATE POLICY "workspace_members_delete_admin" ON public.workspace_members
  FOR DELETE USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- api_keys (restricted to owner/admin)
CREATE POLICY "api_keys_manage_admin" ON public.api_keys
  FOR ALL
  USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- pipeline_stages
CREATE POLICY "pipeline_stages_select_member" ON public.pipeline_stages
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "pipeline_stages_manage_admin" ON public.pipeline_stages
  FOR ALL
  USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- contacts
CREATE POLICY "contacts_select_member" ON public.contacts
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "contacts_insert_member" ON public.contacts
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "contacts_update_member" ON public.contacts
  FOR UPDATE USING (public.is_workspace_member(workspace_id));

CREATE POLICY "contacts_delete_admin" ON public.contacts
  FOR DELETE USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- leads
CREATE POLICY "leads_select_member" ON public.leads
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "leads_insert_member" ON public.leads
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "leads_update_member" ON public.leads
  FOR UPDATE USING (public.is_workspace_member(workspace_id));

CREATE POLICY "leads_delete_admin" ON public.leads
  FOR DELETE USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- touchpoints
CREATE POLICY "touchpoints_select_member" ON public.touchpoints
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "touchpoints_insert_member" ON public.touchpoints
  FOR INSERT WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "touchpoints_delete_admin" ON public.touchpoints
  FOR DELETE USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- ad_spends
CREATE POLICY "ad_spends_select_member" ON public.ad_spends
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "ad_spends_manage_admin" ON public.ad_spends
  FOR ALL
  USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
--> statement-breakpoint

-- import_jobs
CREATE POLICY "import_jobs_select_member" ON public.import_jobs
  FOR SELECT USING (public.is_workspace_member(workspace_id));

CREATE POLICY "import_jobs_manage_admin" ON public.import_jobs
  FOR ALL
  USING (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]))
  WITH CHECK (public.has_workspace_role(workspace_id, ARRAY['owner', 'admin']::public.workspace_role[]));
