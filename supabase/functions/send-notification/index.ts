import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";

const supabaseUrl =
  Deno.env.get("PROJECT_URL") ?? Deno.env.get("SUPABASE_URL");
const serviceRoleKey =
  Deno.env.get("SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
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

type EventType = "version_uploaded" | "comment_added" | "version_approved";

serve(async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return json(405, { error: "Method not allowed." });
    }

    const payload = await req.json().catch(() => null);
    const eventType = payload?.eventType as EventType | undefined;
    const projectId = payload?.projectId as string | undefined;
    const projectName = payload?.projectName as string | undefined;
    const versionLabel = payload?.versionLabel as string | undefined;
    const actorId = payload?.actorId as string | undefined;
    const actorName = payload?.actorName as string | undefined;
    const commentText = payload?.commentText as string | undefined;
    const origin = (payload?.appUrl as string | undefined) ?? appUrl ?? "";

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) {
      return json(401, { error: "Missing auth token." });
    }

    if (!eventType || !projectId) {
      return json(400, { error: "Missing eventType or projectId." });
    }

    const { data: userData, error: userError } =
      await adminSupabase.auth.getUser(token);
    if (userError || !userData?.user) {
      return json(401, { error: "Invalid auth token." });
    }

    const { data: membership, error: memberError } = await adminSupabase
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .eq("user_id", userData.user.id)
      .single();

    if (memberError || !membership) {
      return json(403, { error: "Not a project member." });
    }

    if (!resendKey || !fromEmail) {
      return json(500, { error: "Email service not configured." });
    }

    const { data: project, error: projectError } = await adminSupabase
      .from("projects")
      .select("id,name,slug")
      .eq("id", projectId)
      .single();

    if (projectError || !project) {
      return json(404, { error: "Project not found." });
    }

    const { data: members, error: membersError } = await adminSupabase
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId);

    if (membersError || !members?.length) {
      return json(200, { ok: true, sent: 0 });
    }

    const recipientIds = members
      .map((m) => m.user_id)
      .filter((id) => id !== (actorId ?? userData.user.id));

    if (recipientIds.length === 0) {
      return json(200, { ok: true, sent: 0 });
    }

    const actor = actorName ?? userData.user.user_metadata?.full_name ?? userData.user.email ?? "Someone";
    const projectLink = origin
      ? `${origin}/app/projects/${project.slug}`
      : "";

    let subject = "";
    let text = "";
    let html = "";

    if (eventType === "version_uploaded") {
      subject = `${actor} uploaded ${versionLabel ?? "a new version"} to ${project.name}`;
      text = `${actor} uploaded ${versionLabel ?? "a new version"} to ${project.name}.\n\nView: ${projectLink}`;
      html = `<p>${actor} uploaded <strong>${versionLabel ?? "a new version"}</strong> to ${project.name}.</p><p><a href="${projectLink}">View project</a></p>`;
    } else if (eventType === "comment_added") {
      const commentPreview = commentText
        ? commentText.length > 80
          ? commentText.slice(0, 80) + "..."
          : commentText
        : "a comment";
      subject = `${actor} added a comment on ${project.name}`;
      text = `${actor} added a comment on ${project.name}.\n\n"${commentPreview}"\n\nView: ${projectLink}`;
      html = `<p>${actor} added a comment on ${project.name}.</p><p style="margin: 12px 0; padding: 12px; background: #f4f4f5; border-radius: 8px;">"${commentPreview}"</p><p><a href="${projectLink}">View project</a></p>`;
    } else if (eventType === "version_approved") {
      subject = `${actor} approved ${versionLabel ?? "a version"} of ${project.name}`;
      text = `${actor} approved ${versionLabel ?? "a version"} of ${project.name}.\n\nView: ${projectLink}`;
      html = `<p>${actor} approved <strong>${versionLabel ?? "a version"}</strong> of ${project.name}.</p><p><a href="${projectLink}">View project</a></p>`;
    } else {
      return json(400, { error: "Invalid eventType." });
    }

    let sent = 0;
    for (const userId of recipientIds) {
      const { data: authUser } = await adminSupabase.auth.admin.getUserById(
        userId,
      );
      if (!authUser?.user?.email) continue;

      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromEmail,
          to: authUser.user.email,
          subject: `Cutnote: ${subject}`,
          text,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 560px;">
              <p style="margin: 0 0 8px; color: #71717a;">Cutnote</p>
              ${html}
            </div>
          `,
        }),
      });

      if (response.ok) sent++;
    }

    return json(200, { ok: true, sent });
  } catch (error) {
    console.error("send-notification error", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return json(500, { error: message });
  }
});
