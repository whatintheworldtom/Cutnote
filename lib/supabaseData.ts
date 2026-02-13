import { supabase } from "@/lib/supabaseClient";
import * as tus from "tus-js-client";

export type TeamRow = {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
};

export type TeamRole = "owner" | "member";

export type ProjectRole = "owner" | "editor" | "reviewer";

export type ProjectMemberRow = {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  created_at: string;
};

export type ProjectInviteRow = {
  id: string;
  team_invite_id: string;
  project_id: string;
  role: ProjectRole;
  created_at: string;
};

export type ReviewLinkRow = {
  id: string;
  project_id: string;
  version_id: string;
  token: string;
  created_by: string;
  pin_hash: string | null;
  expires_at: string | null;
  created_at: string;
};

export type TeamMemberRow = {
  id: string;
  team_id: string;
  user_id: string;
  role: TeamRole;
  created_at: string;
};

export type ProfileRow = {
  id: string;
  display_name: string;
  created_at: string;
};

export type TeamInviteRow = {
  id: string;
  team_id: string;
  email: string;
  role: TeamRole;
  invited_by: string;
  created_at: string;
  accepted_at: string | null;
};

export type ProjectRow = {
  id: string;
  team_id: string;
  name: string;
  slug: string;
  milestone: string;
  created_at: string;
  updated_at: string;
};

export type VersionRow = {
  id: string;
  project_id: string;
  label: string;
  title: string;
  version_number: number;
  video_path: string | null;
  video_name: string | null;
  video_size: number | null;
  created_at: string;
  approved_at: string | null;
};

export type CommentRow = {
  id: string;
  project_id: string;
  version_id: string;
  time: string;
  text: string;
  state: "Open" | "Addressed";
  created_at: string;
  created_by: string | null;
  source?: "team" | "reviewer";
  author_name?: string;
};

export type ActivityRow = {
  id: string;
  team_id: string;
  text: string;
  created_at: string;
};

export type SourceRow = {
  id: string;
  project_id: string;
  file_name: string;
  file_size: number;
  storage_path: string;
  kind: "original" | "proxy";
  original_source_id: string | null;
  optimized_path: string | null;
  optimized_ready: boolean;
  created_at: string;
};

export const getSession = async () => {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    const detail =
      typeof error.context?.body === "string"
        ? error.context.body
        : JSON.stringify(error.context?.body ?? {});
    throw new Error(detail || error.message);
  }
  return data.session;
};

export const ensureTeamForUser = async (userId: string) => {
  const { data: member, error } = await supabase
    .from("team_members")
    .select("team_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (member?.team_id) {
    const { data: team, error: teamError } = await supabase
      .from("teams")
      .select("id,name,owner_id,created_at")
      .eq("id", member.team_id)
      .single();
    if (teamError) throw teamError;
    return team as TeamRow;
  }

  const { data: team, error: teamError } = await supabase
    .from("teams")
    .insert({ name: "My Team", owner_id: userId })
    .select()
    .single();

  if (teamError) throw teamError;
  if (!team) throw new Error("Failed to create team.");

  const { error: memberError } = await supabase
    .from("team_members")
    .insert({ team_id: team.id, user_id: userId, role: "owner" });

  if (memberError) throw memberError;

  return team as TeamRow;
};

export const acceptInvitesForUser = async (userId: string, email?: string | null) => {
  if (!email) return;
  const { data: invites, error } = await supabase
    .from("team_invites")
    .select("*")
    .eq("email", email)
    .is("accepted_at", null);

  if (error) throw error;
  if (!invites?.length) return;

  for (const invite of invites as TeamInviteRow[]) {
    const { error: teamMemberError } = await supabase
      .from("team_members")
      .upsert(
        {
          team_id: invite.team_id,
          user_id: userId,
          role: invite.role,
        },
        { onConflict: "team_id,user_id" },
      );
    if (teamMemberError) throw teamMemberError;
    const { data: projectInvites, error: projectInviteError } = await supabase
      .from("project_invites")
      .select("project_id,role")
      .eq("team_invite_id", invite.id);
    if (projectInviteError) throw projectInviteError;
    if (projectInvites?.length) {
      const rows = projectInvites.map((projectInvite) => ({
        project_id: projectInvite.project_id,
        user_id: userId,
        role: projectInvite.role,
      }));
      const { error: memberError } = await supabase
        .from("project_members")
        .upsert(rows, { onConflict: "project_id,user_id" });
      if (memberError) throw memberError;
    }
    await supabase
      .from("team_invites")
      .update({ accepted_at: new Date().toISOString() })
      .eq("id", invite.id);
  }
};

export const ensureProfile = async (userId: string, displayName: string) => {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,display_name,created_at")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  if (data) return data as ProfileRow;

  const { data: created, error: insertError } = await supabase
    .from("profiles")
    .insert({ id: userId, display_name: displayName })
    .select()
    .single();

  if (insertError) throw insertError;
  return created as ProfileRow;
};

export const fetchTeamMembers = async (teamId: string) => {
  const { data, error } = await supabase
    .from("team_members")
    .select("id,team_id,user_id,role,created_at,profiles(display_name)")
    .eq("team_id", teamId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => ({
    id: row.id,
    team_id: row.team_id,
    user_id: row.user_id,
    role: row.role,
    created_at: row.created_at,
    display_name: row.profiles?.display_name ?? "Unknown",
  })) as (TeamMemberRow & { display_name: string })[];
};

export const fetchTeamInvites = async (teamId: string) => {
  const { data, error } = await supabase
    .from("team_invites")
    .select("*")
    .eq("team_id", teamId)
    .is("accepted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as TeamInviteRow[];
};

export const fetchTeamProjects = async (teamId: string) => {
  const { data, error } = await supabase
    .from("projects")
    .select("id,team_id,name,slug,milestone,created_at,updated_at")
    .eq("team_id", teamId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as ProjectRow[];
};

const hashPin = async (value: string) => {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};

export const createReviewLink = async (payload: {
  projectId: string;
  versionId: string;
  createdBy: string;
  expiresAt?: string | null;
  pin?: string | null;
}) => {
  const token = crypto.randomUUID().replace(/-/g, "");
  const pinHash = payload.pin ? await hashPin(payload.pin) : null;
  const { data, error } = await supabase
    .from("review_links")
    .insert({
      project_id: payload.projectId,
      version_id: payload.versionId,
      token,
      created_by: payload.createdBy,
      pin_hash: pinHash,
      expires_at: payload.expiresAt ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return data as ReviewLinkRow;
};

export const fetchReviewLink = async (token: string, pin?: string | null) => {
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/review-link`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    },
    body: JSON.stringify({ token, pin: pin || null }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (body as { error?: string })?.error ?? `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return body as {
    project: { id: string; name: string };
    version: { id: string; label: string; title: string; created_at: string };
    videoUrl: string;
    comments: CommentRow[];
  };
};

export const createReviewComment = async (payload: {
  token: string;
  time: string;
  text: string;
  pin?: string | null;
}) => {
  const { data, error } = await supabase.functions.invoke("review-link", {
    body: {
      token: payload.token,
      action: "comment",
      time: payload.time,
      text: payload.text,
      pin: payload.pin || null,
    },
  });
  if (error) {
    const detail =
      typeof error.context?.body === "string"
        ? error.context.body
        : JSON.stringify(error.context?.body ?? {});
    try {
      const parsed = JSON.parse(detail);
      throw new Error(parsed.error || error.message);
    } catch {
      throw new Error(detail || error.message);
    }
  }
  return data as { comment: CommentRow };
};

export const sendNotification = async (payload: {
  eventType: "version_uploaded" | "comment_added" | "version_approved";
  projectId: string;
  projectName: string;
  versionLabel?: string;
  commentText?: string;
}) => {
  let { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const refreshed = await supabase.auth.refreshSession();
    sessionData = refreshed.data;
  }
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) return;

  const appUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "";
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/send-notification`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
    },
    body: JSON.stringify({
      eventType: payload.eventType,
      projectId: payload.projectId,
      projectName: payload.projectName,
      versionLabel: payload.versionLabel,
      commentText: payload.commentText,
      appUrl,
    }),
  });
  if (!res.ok) {
    console.warn("Notification failed:", await res.text());
  }
};

export const inviteMember = async (payload: {
  teamId: string;
  email: string;
  role: TeamRole;
  projectIds: string[];
  projectRole: ProjectRole;
  invitedBy: string;
}) => {
  let invite = null as TeamInviteRow | null;
  const { error: upsertError } = await supabase
    .from("team_invites")
    .upsert(
      {
        team_id: payload.teamId,
        email: payload.email,
        role: payload.role,
        invited_by: payload.invitedBy,
      },
      { onConflict: "team_id,email", ignoreDuplicates: true },
    );
  if (upsertError) throw upsertError;
  const { data: existing, error: existingError } = await supabase
    .from("team_invites")
    .select("*")
    .eq("team_id", payload.teamId)
    .eq("email", payload.email)
    .is("accepted_at", null)
    .maybeSingle();
  if (existingError) throw existingError;
  invite = existing ?? null;
  if (!invite) throw new Error("Failed to create invite.");

  if (payload.projectIds.length) {
    const rows = payload.projectIds.map((projectId) => ({
      team_invite_id: invite.id,
      project_id: projectId,
      role: payload.projectRole,
    }));
    const { error: projectInviteError } = await supabase
      .from("project_invites")
      .upsert(rows, { onConflict: "team_invite_id,project_id" });
    if (projectInviteError) throw projectInviteError;
  }

  let { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const refreshed = await supabase.auth.refreshSession();
    sessionData = refreshed.data;
  }
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error("Not authenticated.");
  }

  const appUrl =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "";
  await supabase.functions.invoke("send-invite", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    body: {
      email: payload.email,
      teamId: payload.teamId,
      inviteId: invite.id,
      role: payload.role,
      projectRole: payload.projectRole,
      projectIds: payload.projectIds,
      appUrl,
    },
  });
};

export const updateMemberRole = async (payload: {
  memberId: string;
  role: TeamRole;
}) => {
  const { data, error } = await supabase
    .from("team_members")
    .update({ role: payload.role })
    .eq("id", payload.memberId)
    .select()
    .single();
  if (error) throw error;
  return data as TeamMemberRow;
};

export const removeMember = async (memberId: string) => {
  const { error } = await supabase.from("team_members").delete().eq("id", memberId);
  if (error) throw error;
};

export const fetchDashboardData = async (payload: {
  teamId: string;
  userId: string;
}) => {
  const { data: projects, error: projectsError } = await supabase
    .from("projects")
    .select("*, project_members!inner(user_id)")
    .eq("team_id", payload.teamId)
    .eq("project_members.user_id", payload.userId)
    .order("updated_at", { ascending: false });

  if (projectsError) throw projectsError;
  const projectIds = (projects ?? []).map((project) => project.id);

  let versions: VersionRow[] = [];
  let comments: CommentRow[] = [];

  if (projectIds.length) {
    const { data: versionsData, error: versionsError } = await supabase
      .from("versions")
      .select("*")
      .in("project_id", projectIds);

    if (versionsError) throw versionsError;
    versions = (versionsData ?? []) as VersionRow[];

    const { data: commentsData, error: commentsError } = await supabase
      .from("comments")
      .select("*")
      .in("project_id", projectIds);

    if (commentsError) throw commentsError;
    const commentRows = (commentsData ?? []) as CommentRow[];
    const authorIds = [...new Set(commentRows.map((c) => c.created_by).filter(Boolean))] as string[];
    let authorNames: Record<string, string> = {};
    if (authorIds.length) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, display_name")
        .in("id", authorIds);
      authorNames = Object.fromEntries(
        (profiles ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]),
      );
    }
    comments = commentRows.map((c) => ({
      ...c,
      author_name: c.created_by
        ? authorNames[c.created_by] ?? "Unknown"
        : c.source === "reviewer"
          ? "Reviewer"
          : "Team member",
    }));
  }

  const { data: activity, error: activityError } = await supabase
    .from("activity")
    .select("*")
    .eq("team_id", payload.teamId)
    .order("created_at", { ascending: false })
    .limit(12);

  if (activityError) throw activityError;

  return {
    projects: (projects ?? []) as ProjectRow[],
    versions,
    comments,
    activity: (activity ?? []) as ActivityRow[],
  };
};

export const createProject = async (payload: {
  teamId: string;
  name: string;
  slug: string;
  milestone: string;
  userId: string;
}) => {
  const { data: project, error } = await supabase
    .from("projects")
    .insert({
      team_id: payload.teamId,
      name: payload.name,
      slug: payload.slug,
      milestone: payload.milestone,
    })
    .select()
    .single();

  if (error) throw error;

  const { error: membershipError } = await supabase.from("project_members").insert({
    project_id: project.id,
    user_id: payload.userId,
    role: "owner",
  });
  if (membershipError) throw membershipError;

  await supabase.from("activity").insert({
    team_id: payload.teamId,
    text: `Created project ${payload.name}.`,
  });

  return project as ProjectRow;
};

export const fetchProjectBySlug = async (teamId: string, slug: string) => {
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("team_id", teamId)
    .eq("slug", slug)
    .single();

  if (error) throw error;
  return data as ProjectRow;
};

export const fetchProjectData = async (projectId: string) => {
  const { data: versions, error: versionsError } = await supabase
    .from("versions")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (versionsError) throw versionsError;

  const { data: comments, error: commentsError } = await supabase
    .from("comments")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (commentsError) throw commentsError;

  const commentRows = (comments ?? []) as CommentRow[];
  const authorIds = [...new Set(commentRows.map((c) => c.created_by).filter(Boolean))] as string[];
  let authorNames: Record<string, string> = {};
  if (authorIds.length) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, display_name")
      .in("id", authorIds);
    authorNames = Object.fromEntries(
      (profiles ?? []).map((p: { id: string; display_name: string }) => [p.id, p.display_name]),
    );
  }
  const commentsWithAuthors: CommentRow[] = commentRows.map((c) => ({
    ...c,
    author_name: c.created_by
      ? authorNames[c.created_by] ?? "Unknown"
      : c.source === "reviewer"
        ? "Reviewer"
        : "Team member",
  }));

  return {
    versions: (versions ?? []) as VersionRow[],
    comments: commentsWithAuthors,
  };
};

export const uploadVersionWithProgress = async (payload: {
  projectId: string;
  file: File;
  onProgress?: (percent: number) => void;
}) => {
  const uniqueId = crypto.randomUUID();
  const path = `${payload.projectId}/versions/${uniqueId}-${payload.file.name}`;
  const largeFileThreshold = 100 * 1024 * 1024;

  if (payload.file.size >= largeFileThreshold) {
    let { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) {
      const refreshed = await supabase.auth.refreshSession();
      sessionData = refreshed.data;
    }
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      throw new Error("Not authenticated.");
    }
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
    if (!supabaseUrl || !anonKey) {
      throw new Error("Missing Supabase env vars.");
    }

    await new Promise<void>((resolve, reject) => {
      const upload = new tus.Upload(payload.file, {
        endpoint: `${supabaseUrl}/storage/v1/upload/resumable`,
        uploadSize: payload.file.size,
        chunkSize: 8 * 1024 * 1024,
        retryDelays: [0, 1000, 3000, 5000],
        headers: {
          authorization: `Bearer ${accessToken}`,
          apikey: anonKey,
          "x-upsert": "true",
        },
        metadata: {
          bucketName: "versions",
          objectName: path,
          contentType: payload.file.type || "application/octet-stream",
          cacheControl: "3600",
        },
        onError: (error) => reject(error),
        onProgress: (bytesUploaded, bytesTotal) => {
          const percent = Math.round((bytesUploaded / bytesTotal) * 100);
          payload.onProgress?.(percent);
        },
        onSuccess: () => resolve(),
      });
      upload.start();
    });
  } else {
    const { data, error } = await supabase.storage
      .from("versions")
      .createSignedUploadUrl(path);

    if (error || !data?.signedUrl) {
      throw error ?? new Error("Failed to create signed upload URL.");
    }

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", data.signedUrl, true);
      xhr.setRequestHeader(
        "content-type",
        payload.file.type || "application/octet-stream",
      );
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.round((event.loaded / event.total) * 100);
        payload.onProgress?.(percent);
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Upload failed with status ${xhr.status}.`));
        }
      };
      xhr.onerror = () => reject(new Error("Upload failed."));
      xhr.send(payload.file);
    });
  }

  return {
    path,
    fileName: payload.file.name,
    fileSize: payload.file.size,
  };
};

export const fetchSources = async (projectId: string) => {
  const { data, error } = await supabase
    .from("sources")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []) as SourceRow[];
};

export const uploadSource = async (payload: {
  projectId: string;
  file: File;
}) => {
  const path = `${payload.projectId}/originals/${payload.file.name}`;
  const { error: uploadError } = await supabase.storage
    .from("sources")
    .upload(path, payload.file, { upsert: true });

  if (uploadError) throw uploadError;

  const { data: source, error } = await supabase
    .from("sources")
    .insert({
      project_id: payload.projectId,
      file_name: payload.file.name,
      file_size: payload.file.size,
      storage_path: path,
    })
    .select()
    .single();

  if (error) throw error;
  return source as SourceRow;
};

export const uploadSourceWithProgress = async (payload: {
  projectId: string;
  file: File;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}) => {
  const path = `${payload.projectId}/originals/${payload.file.name}`;
  const { data, error } = await supabase.storage
    .from("sources")
    .createSignedUploadUrl(path);

  if (error || !data?.signedUrl) {
    throw error ?? new Error("Failed to create signed upload URL.");
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    if (payload.signal?.aborted) {
      onAbort();
      return;
    }
    payload.signal?.addEventListener("abort", onAbort);

    xhr.open("PUT", data.signedUrl, true);
    xhr.setRequestHeader(
      "content-type",
      payload.file.type || "application/octet-stream",
    );
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.round((event.loaded / event.total) * 100);
      payload.onProgress?.(percent);
    };
    xhr.onload = () => {
      payload.signal?.removeEventListener("abort", onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
      } else {
        reject(new Error(`Upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => {
      payload.signal?.removeEventListener("abort", onAbort);
      reject(new Error("Upload failed."));
    };
    xhr.onabort = () => {
      payload.signal?.removeEventListener("abort", onAbort);
      reject(new DOMException("Upload aborted", "AbortError"));
    };
    xhr.send(payload.file);
  });

  const { data: source, error: insertError } = await supabase
    .from("sources")
    .insert({
      project_id: payload.projectId,
      file_name: payload.file.name,
      file_size: payload.file.size,
      storage_path: path,
    })
    .select()
    .single();

  if (insertError) throw insertError;
  return source as SourceRow;
};

export const requestOptimized = async (
  sourceId: string,
  options?: { delayMs?: number },
): Promise<{ optimizedPath: string; ready: boolean }> => {
  const delayMs = options?.delayMs ?? 300;
  if (delayMs > 0) {
    await new Promise((r) => setTimeout(r, delayMs));
  }
  const base =
    typeof window !== "undefined"
      ? window.location.origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "";
  const url = `${base}/api/request-optimized`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (body as { error?: string })?.error ?? `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return body as { optimizedPath: string; ready: boolean };
};
export const deleteSource = async (source: SourceRow) => {
  const paths: string[] = [source.storage_path];
  if (source.optimized_path) paths.push(source.optimized_path);
  const { error: storageError } = await supabase.storage
    .from("sources")
    .remove(paths);
  if (storageError) {
    console.warn("Failed to remove storage objects:", storageError);
  }
  const { error: dbError } = await supabase.from("sources").delete().eq("id", source.id);
  if (dbError) throw dbError;
};

export const getSourceDownloadUrl = async (storagePath: string) => {
  const { data, error } = await supabase.storage
    .from("sources")
    .createSignedUrl(storagePath, 60 * 60);

  if (error) throw error;
  return data.signedUrl;
};

export const getVersionDownloadUrl = async (storagePath: string) => {
  const { data, error } = await supabase.storage
    .from("versions")
    .createSignedUrl(storagePath, 60 * 60);

  if (error) throw error;
  return data.signedUrl;
};

export const downloadSourcesZip = async (projectId: string, mode: "originals" | "optimized") => {
  let { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const refreshed = await supabase.auth.refreshSession();
    sessionData = refreshed.data;
  }
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error("Not authenticated.");
  }
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  const { data, error } = await supabase.functions.invoke("download-sources", {
    body: { projectId, mode },
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: anonKey,
    },
  });

  if (error) {
    const detail =
      typeof error.context?.body === "string"
        ? error.context.body
        : JSON.stringify(error.context?.body ?? {});
    throw new Error(detail || error.message);
  }
  if (!data?.url) {
    throw new Error("No download URL returned.");
  }
  return data.url as string;
};

export const createVersion = async (payload: {
  projectId: string;
  title: string;
  videoPath?: string | null;
  videoName?: string | null;
  videoSize?: number | null;
}) => {
  const { data: version, error } = await supabase.rpc("create_version", {
    p_project_id: payload.projectId,
    p_title: payload.title,
  });

  if (error) throw error;
  let updatedVersion = version;
  if (payload.videoPath || payload.videoName || payload.videoSize) {
    const { data: updated, error: updateError } = await supabase
      .from("versions")
      .update({
        video_path: payload.videoPath ?? null,
        video_name: payload.videoName ?? null,
        video_size: payload.videoSize ?? null,
      })
      .eq("id", version.id)
      .select()
      .single();
    if (updateError) throw updateError;
    updatedVersion = updated;
  }
  await supabase
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", payload.projectId);
  const { data: project } = await supabase
    .from("projects")
    .select("team_id,name")
    .eq("id", payload.projectId)
    .single();
  if (project) {
    await supabase.from("activity").insert({
      team_id: project.team_id,
      text: `Uploaded ${version.label} of ${project.name}.`,
    });
  }
  return updatedVersion as VersionRow;
};

export const createComment = async (payload: {
  projectId: string;
  versionId: string;
  time: string;
  text: string;
}) => {
  let { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    const refreshed = await supabase.auth.refreshSession();
    sessionData = refreshed.data;
  }
  const userId = sessionData.session?.user?.id ?? null;

  const { data: comment, error } = await supabase
    .from("comments")
    .insert({
      project_id: payload.projectId,
      version_id: payload.versionId,
      time: payload.time,
      text: payload.text,
      state: "Open",
      source: "team",
      created_by: userId,
    })
    .select()
    .single();

  if (error) throw error;
  await supabase
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", payload.projectId);
  const { data: project } = await supabase
    .from("projects")
    .select("team_id,name")
    .eq("id", payload.projectId)
    .single();
  if (project) {
    await supabase.from("activity").insert({
      team_id: project.team_id,
      text: `Comment added to ${project.name}.`,
    });
  }
  let authorName = "Unknown";
  if (userId) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name")
      .eq("id", userId)
      .single();
    authorName = profile?.display_name ?? "Unknown";
  }
  return { ...comment, author_name: authorName } as CommentRow;
};

export const updateCommentState = async (payload: {
  commentId: string;
  state: CommentRow["state"];
}) => {
  const { data: comment, error } = await supabase
    .from("comments")
    .update({ state: payload.state })
    .eq("id", payload.commentId)
    .select()
    .single();

  if (error) throw error;
  return comment as CommentRow;
};

export const updateComment = async (payload: {
  commentId: string;
  text: string;
}) => {
  const { data: comment, error } = await supabase
    .from("comments")
    .update({ text: payload.text })
    .eq("id", payload.commentId)
    .select()
    .single();

  if (error) throw error;
  return comment as CommentRow;
};

export const deleteComment = async (commentId: string) => {
  const { error } = await supabase
    .from("comments")
    .delete()
    .eq("id", commentId);

  if (error) throw error;
};

export const approveVersion = async (payload: {
  projectId: string;
  versionId: string;
  label: string;
  projectName: string;
  teamId: string;
}) => {
  const { data: version, error } = await supabase
    .from("versions")
    .update({ approved_at: new Date().toISOString() })
    .eq("id", payload.versionId)
    .select()
    .single();

  if (error) throw error;

  await supabase.from("activity").insert({
    team_id: payload.teamId,
    text: `Approved ${payload.label} of ${payload.projectName}.`,
  });

  return version as VersionRow;
};

export const updateProjectMilestone = async (payload: {
  projectId: string;
  milestone: string;
}) => {
  const { data: project, error } = await supabase
    .from("projects")
    .update({
      milestone: payload.milestone,
      updated_at: new Date().toISOString(),
    })
    .eq("id", payload.projectId)
    .select()
    .single();

  if (error) throw error;
  return project as ProjectRow;
};
