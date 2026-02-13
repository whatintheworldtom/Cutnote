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

serve(async (req) => {
  try {
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return json(405, { error: "Method not allowed." });
    }

    const payload = await req.json().catch(() => null);
    const email = payload?.email as string | undefined;
    const teamId = payload?.teamId as string | undefined;
    const inviteId = payload?.inviteId as string | undefined;
    const role = payload?.role as string | undefined;
    const projectRole = payload?.projectRole as string | undefined;
    const projectIds = (payload?.projectIds as string[] | undefined) ?? [];
    const origin = (payload?.appUrl as string | undefined) ?? appUrl ?? "";

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!token) {
      return json(401, { error: "Missing auth token." });
    }

    if (!email || !teamId || !inviteId) {
      return json(400, { error: "Missing email, teamId, or inviteId." });
    }
    const { data: userData, error: userError } = await adminSupabase.auth.getUser(token);
    if (userError || !userData?.user) {
      return json(401, { error: "Invalid auth token." });
    }

    const { data: invite, error: inviteError } = await adminSupabase
      .from("team_invites")
      .select("id,team_id,invited_by")
      .eq("id", inviteId)
      .single();

    if (inviteError || !invite) {
      return json(404, { error: "Invite not found." });
    }

    if (invite.team_id !== teamId || invite.invited_by !== userData.user.id) {
      return json(403, { error: "Not allowed to send this invite." });
    }

    if (!resendKey || !fromEmail) {
      return json(500, { error: "Email service not configured." });
    }

    const { data: team, error: teamError } = await adminSupabase
      .from("teams")
      .select("id,name")
      .eq("id", teamId)
      .single();

    if (teamError || !team) {
      return json(404, { error: "Team not found." });
    }

    let projectNames: string[] = [];
    if (projectIds.length) {
      const { data: projects } = await adminSupabase
        .from("projects")
        .select("id,name")
        .in("id", projectIds);
      projectNames = (projects ?? []).map((project) => project.name);
    }

    const signinUrl = origin ? `${origin}/signin?email=${encodeURIComponent(email)}` : "";
    const signupUrl = origin ? `${origin}/signup?email=${encodeURIComponent(email)}` : "";
    const projectLine = projectNames.length
      ? `Project access: ${projectNames.join(", ")} (${projectRole ?? "reviewer"})`
      : "Project access: none";

    const text = `You have been invited to join ${team.name} on Cutnote.

Team role: ${role ?? "member"}
${projectLine}

Sign in: ${signinUrl}
Sign up: ${signupUrl}
`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;">
        <h2 style="margin: 0 0 12px;">You’re invited to Cutnote</h2>
        <p style="margin: 0 0 8px;">You’ve been invited to join <strong>${team.name}</strong>.</p>
        <p style="margin: 0 0 8px;">Team role: <strong>${role ?? "member"}</strong></p>
        <p style="margin: 0 0 16px;">${projectLine}</p>
        <p style="margin: 0 0 8px;">
          <a href="${signinUrl}">Sign in</a> or
          <a href="${signupUrl}">create an account</a> to accept.
        </p>
      </div>
    `;

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: email,
        subject: `You’re invited to ${team.name} on Cutnote`,
        text,
        html,
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      return json(500, { error: "Failed to send email.", detail });
    }

    return json(200, { ok: true });
  } catch (error) {
    console.error("send-invite error", error);
    const message = error instanceof Error ? error.message : "Unknown error.";
    return json(500, { error: message });
  }
});
