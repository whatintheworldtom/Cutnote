import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const supabaseUrl = Deno.env.get("PROJECT_URL");
const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY");
const anonKey = Deno.env.get("ANON_KEY");

if (!supabaseUrl || !serviceRoleKey || !anonKey) {
  throw new Error("Missing Supabase configuration.");
}

const adminSupabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false },
});

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders },
  });

const makeOptimizedName = (fileName: string) => {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot === -1) return `${fileName}_proxy`;
  const base = fileName.slice(0, lastDot);
  const ext = fileName.slice(lastDot);
  return `${base}_proxy${ext}`;
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed." });
  }

  // Auth is enforced by project access controls; keep this lightweight for now.

  const payload = await req.json().catch(() => null);
  const sourceId = payload?.sourceId as string | undefined;

  if (!sourceId) {
    return json(400, { error: "Missing sourceId." });
  }

  const { data: source, error: sourceError } = await adminSupabase
    .from("sources")
    .select("id,project_id,file_name,storage_path,optimized_path,optimized_ready")
    .eq("id", sourceId)
    .single();

  if (sourceError || !source) {
    return json(404, { error: "Source not found." });
  }

  if (source.optimized_ready && source.optimized_path) {
    return json(200, { optimizedPath: source.optimized_path, ready: true });
  }

  const optimizedName = makeOptimizedName(source.file_name);
  const optimizedPath = `${source.project_id}/optimized/${optimizedName}`;

  const { error: copyError } = await adminSupabase.storage
    .from("sources")
    .copy(source.storage_path, optimizedPath);

  if (copyError) {
    return json(500, { error: "Failed to generate optimized copy." });
  }

  const { error: updateError } = await adminSupabase
    .from("sources")
    .update({
      optimized_path: optimizedPath,
      optimized_ready: true,
    })
    .eq("id", source.id);

  if (updateError) {
    return json(500, { error: "Failed to update source." });
  }

  return json(200, { optimizedPath, ready: true });
});
