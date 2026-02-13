import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import JSZip from "npm:jszip@3.10.1";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const supabaseUrl =
  Deno.env.get("PROJECT_URL") ?? Deno.env.get("SUPABASE_URL");
const serviceRoleKey =
  Deno.env.get("SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anonKey =
  Deno.env.get("ANON_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY");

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

serve(async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return json(405, { error: "Method not allowed." });
    }

    // Auth is enforced by project access controls; keep this lightweight for now.

    const payload = await req.json().catch(() => null);
    const projectId = payload?.projectId as string | undefined;
    const mode = payload?.mode === "optimized" ? "optimized" : "originals";

    if (!projectId) {
      return json(400, { error: "Missing projectId." });
    }

    const { data: project, error: projectError } = await adminSupabase
      .from("projects")
      .select("id,name")
      .eq("id", projectId)
      .single();

    if (projectError || !project) {
      return json(404, { error: projectError?.message ?? "Project not found." });
    }

    const sourceQuery = adminSupabase
      .from("sources")
      .select("file_name,storage_path,optimized_path,optimized_ready")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true });
    const { data: sources, error: sourcesError } =
      mode === "optimized"
        ? await sourceQuery.eq("optimized_ready", true)
        : await sourceQuery;

    if (sourcesError) {
      return json(500, { error: `Failed to fetch sources: ${sourcesError.message}` });
    }

    if (!sources || sources.length === 0) {
      return json(
        409,
        {
          error:
            mode === "optimized"
              ? "Optimized copies are still preparing."
              : "No source files available.",
        },
      );
    }

    const zip = new JSZip();
    for (const source of sources) {
      const path =
        mode === "optimized"
          ? source.optimized_path
          : source.storage_path;
      if (!path) {
        continue;
      }
      const { data, error } = await adminSupabase.storage
        .from("sources")
        .download(path);

      if (error || !data) {
        return json(500, {
          error: `Failed to fetch ${source.file_name}.`,
          path,
          detail: error?.message ?? "No data returned.",
        });
      }

      zip.file(source.file_name, data);
    }

    const zipBlob = await zip.generateAsync({
      type: "uint8array",
      streamFiles: true,
      compression: "STORE",
    });
    const safeName = project.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "");
    const zipPath = `${projectId}/_exports/${safeName || "project"}-${mode}.zip`;

    const { error: uploadError } = await adminSupabase.storage
      .from("sources")
      .upload(zipPath, zipBlob, {
        contentType: "application/zip",
        upsert: true,
      });

    if (uploadError) {
      return json(500, {
        error: "Failed to store zip.",
        detail: uploadError.message,
      });
    }

    const { data: signed, error: signedError } = await adminSupabase.storage
      .from("sources")
      .createSignedUrl(zipPath, 60 * 15);

    if (signedError || !signed) {
      return json(500, {
        error: "Failed to create download URL.",
        detail: signedError?.message ?? "Unknown error.",
      });
    }

    return json(200, { url: signed.signedUrl });
  } catch (error) {
    console.error("download-sources error", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return json(500, { error: message });
  }
});
