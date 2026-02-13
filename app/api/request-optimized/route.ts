import { createClient } from "@supabase/supabase-js";
import { loadEnvConfig } from "@next/env";
import { NextResponse } from "next/server";

loadEnvConfig(process.cwd());

function getConfig() {
  let supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") ?? "";
  if (supabaseUrl && !supabaseUrl.includes(".supabase.co")) {
    const ref = supabaseUrl.replace(/^https?:\/\//, "");
    supabaseUrl = `https://${ref}.supabase.co`;
  }
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SERVICE_ROLE_KEY;
  return { supabaseUrl, serviceRoleKey };
}

function makeOptimizedName(fileName: string) {
  const lastDot = fileName.lastIndexOf(".");
  if (lastDot === -1) return `${fileName}_proxy`;
  const base = fileName.slice(0, lastDot);
  const ext = fileName.slice(lastDot);
  return `${base}_proxy${ext}`;
}

export async function POST(req: Request) {
  const { supabaseUrl, serviceRoleKey } = getConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    const missing = [
      !supabaseUrl && "NEXT_PUBLIC_SUPABASE_URL",
      !serviceRoleKey && "SUPABASE_SERVICE_ROLE_KEY",
    ]
      .filter(Boolean)
      .join(", ");
    return NextResponse.json(
      {
        error: `Missing env: ${missing}. Add to .env.local (see .env.example), restart dev server. Check for typos—name must be exactly SUPABASE_SERVICE_ROLE_KEY.`,
      },
      { status: 500 },
    );
  }
  const body = await req.json().catch(() => null);
  const sourceId = body?.sourceId as string | undefined;
  if (!sourceId) {
    return NextResponse.json({ error: "Missing sourceId." }, { status: 400 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data: source, error: sourceError } = await admin
    .from("sources")
    .select("id,project_id,file_name,storage_path,optimized_path,optimized_ready")
    .eq("id", sourceId)
    .single();

  if (sourceError || !source) {
    return NextResponse.json({ error: "Source not found." }, { status: 404 });
  }

  if (source.optimized_ready && source.optimized_path) {
    return NextResponse.json({
      optimizedPath: source.optimized_path,
      ready: true,
    });
  }

  const optimizedName = makeOptimizedName(source.file_name);
  const optimizedPath = `${source.project_id}/optimized/${optimizedName}`;

  const { error: copyError } = await admin.storage
    .from("sources")
    .copy(source.storage_path, optimizedPath);

  if (copyError) {
    return NextResponse.json(
      { error: "Failed to generate optimized copy." },
      { status: 500 },
    );
  }

  const { error: updateError } = await admin
    .from("sources")
    .update({
      optimized_path: optimizedPath,
      optimized_ready: true,
    })
    .eq("id", source.id);

  if (updateError) {
    return NextResponse.json(
      { error: "Failed to update source." },
      { status: 500 },
    );
  }

  return NextResponse.json({ optimizedPath, ready: true });
}
