import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const supabaseUrl =
  Deno.env.get("PROJECT_URL") ?? Deno.env.get("SUPABASE_URL");
const serviceRoleKey =
  Deno.env.get("SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("ANON_KEY");
const resendKey = Deno.env.get("RESEND_API_KEY");
const fromEmail = Deno.env.get("FROM_EMAIL");
const appUrl = Deno.env.get("APP_URL");

if (!supabaseUrl || !serviceRoleKey) {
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

const hashPin = async (value: string) => {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

serve(async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return json(405, { error: "Method not allowed." });
    }

    const payload = await req.json().catch(() => null);
    const token = payload?.token as string | undefined;
    const action = payload?.action as string | undefined;
    const pin = payload?.pin as string | undefined;

    if (!token) {
      return json(400, { error: "Missing token." });
    }

    const { data: link, error: linkError } = await adminSupabase
      .from("review_links")
      .select("id,project_id,version_id,expires_at,pin_hash")
      .eq("token", token)
      .single();

    if (linkError || !link) {
      return json(404, { error: "Link not found." });
    }

    if (link.expires_at && new Date(link.expires_at) < new Date()) {
      return json(410, { error: "Link expired." });
    }

    if (link.pin_hash) {
      if (!pin) {
        return json(401, { error: "PIN_REQUIRED" });
      }
      const hashed = await hashPin(pin);
      if (hashed !== link.pin_hash) {
        return json(401, { error: "INVALID_PIN" });
      }
    }

    if (action === "comment") {
      const time = payload?.time as string | undefined;
      const text = payload?.text as string | undefined;
      if (!time || !text) {
        return json(400, { error: "Missing comment fields." });
      }
      let createdBy: string | null = null;
      const authHeader = req.headers.get("Authorization");
      if (authHeader && anonKey) {
        try {
          const userClient = createClient(supabaseUrl, anonKey, {
            global: { headers: { Authorization: authHeader } },
          });
          const { data: { user } } = await userClient.auth.getUser();
          createdBy = user?.id ?? null;
        } catch {
          // Ignore auth errors; remain anonymous
        }
      }
      const { data: comment, error: commentError } = await adminSupabase
        .from("comments")
        .insert({
          project_id: link.project_id,
          version_id: link.version_id,
          time,
          text,
          state: "Open",
          source: "reviewer",
          created_by: createdBy,
        })
        .select()
        .single();
      if (commentError) {
        return json(500, { error: "Failed to create comment." });
      }

      let authorName = "Reviewer";
      if (comment?.created_by) {
        const { data: profile } = await adminSupabase
          .from("profiles")
          .select("display_name")
          .eq("id", comment.created_by)
          .single();
        authorName = profile?.display_name ?? "Unknown";
      }
      const commentWithAuthor = { ...comment, author_name: authorName };

      if (resendKey && fromEmail) {
        const { data: proj } = await adminSupabase
          .from("projects")
          .select("id,name,slug")
          .eq("id", link.project_id)
          .single();
        const { data: vers } = await adminSupabase
          .from("versions")
          .select("label")
          .eq("id", link.version_id)
          .single();
        const { data: members } = await adminSupabase
          .from("project_members")
          .select("user_id")
          .eq("project_id", link.project_id);
        const projectLink = appUrl
          ? `${appUrl}/app/projects/${proj?.slug ?? ""}`
          : "";
        const commentPreview =
          text.length > 80 ? text.slice(0, 80) + "..." : text;
        const subject = `Cutnote: A reviewer added a comment on ${proj?.name ?? "project"}`;
        const html = `<p>A reviewer added a comment on <strong>${proj?.name ?? "project"}</strong>.</p><p style="margin: 12px 0; padding: 12px; background: #f4f4f5; border-radius: 8px;">"${commentPreview}"</p><p><a href="${projectLink}">View project</a></p>`;

        for (const m of members ?? []) {
          const { data: authUser } =
            await adminSupabase.auth.admin.getUserById(m.user_id);
          if (authUser?.user?.email) {
            await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${resendKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: fromEmail,
                to: authUser.user.email,
                subject,
                html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px;"><p style="margin: 0 0 8px; color: #71717a;">Cutnote</p>${html}</div>`,
              }),
            });
          }
        }
      }

      return json(200, { comment: commentWithAuthor });
    }

    const { data: version, error: versionError } = await adminSupabase
      .from("versions")
      .select("id,label,title,video_path,created_at")
      .eq("id", link.version_id)
      .single();

    if (versionError || !version) {
      return json(404, { error: "Version not found." });
    }

    const { data: project, error: projectError } = await adminSupabase
      .from("projects")
      .select("id,name")
      .eq("id", link.project_id)
      .single();

    if (projectError || !project) {
      return json(404, { error: "Project not found." });
    }

    if (!version.video_path) {
      return json(404, { error: "No review video uploaded." });
    }

    const { data: signed, error: signedError } = await adminSupabase.storage
      .from("versions")
      .createSignedUrl(version.video_path, 60 * 30);

    if (signedError || !signed) {
      return json(500, { error: "Failed to create signed URL." });
    }

    const { data: commentsRaw, error: commentsError } = await adminSupabase
      .from("comments")
      .select("*")
      .eq("version_id", link.version_id)
      .eq("source", "reviewer")
      .order("created_at", { ascending: true });

    if (commentsError) {
      return json(500, { error: "Failed to load comments." });
    }

    const comments = (commentsRaw ?? []) as { id: string; created_by: string | null; [k: string]: unknown }[];
    const authorIds = [...new Set(comments.map((c) => c.created_by).filter(Boolean))] as string[];
    let authorNames: Record<string, string> = {};
    if (authorIds.length) {
      const { data: profiles } = await adminSupabase
        .from("profiles")
        .select("id, display_name")
        .in("id", authorIds);
      authorNames = Object.fromEntries(
        (profiles ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]),
      );
    }
    const commentsWithAuthors = comments.map((c) => ({
      ...c,
      author_name: c.created_by ? authorNames[c.created_by] ?? "Unknown" : "Reviewer",
    }));

    return json(200, {
      project,
      version,
      videoUrl: signed.signedUrl,
      comments: commentsWithAuthors,
    });
  } catch (error) {
    console.error("review-link error", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return json(500, { error: message });
  }
});
