import { createClient } from "@supabase/supabase-js";
import { parseServerEnv } from "@/lib/env";

/**
 * Creates a privileged server-only Supabase admin client using SUPABASE_SERVICE_ROLE_KEY.
 * Must only be used in trusted server contexts (e.g. webhook ingestion, background jobs).
 */
export function createSupabaseAdminClient() {
  if (typeof window !== "undefined") {
    throw new Error("createSupabaseAdminClient must never be imported or called on the client.");
  }

  const env = parseServerEnv();

  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
