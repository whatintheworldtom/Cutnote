"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  ActivityRow,
  acceptInvitesForUser,
  CommentRow,
  ensureTeamForUser,
  ensureProfile,
  fetchDashboardData,
  getSession,
  ProjectRow,
  VersionRow,
} from "@/lib/supabaseData";

export default function AppLanding() {
  const statusStyles: Record<string, string> = {
    "Needs action": "border-amber-300 bg-amber-50 text-amber-700",
    Waiting: "border-blue-200 bg-blue-50 text-blue-700",
    Approved: "border-emerald-200 bg-emerald-50 text-emerald-700",
  };
  const [projectsData, setProjectsData] = useState<ProjectRow[]>([]);
  const [versionsData, setVersionsData] = useState<VersionRow[]>([]);
  const [commentsData, setCommentsData] = useState<CommentRow[]>([]);
  const [activityData, setActivityData] = useState<ActivityRow[]>([]);
  const [statusFilter, setStatusFilter] = useState<"needs" | "waiting" | "approved" | null>(
    null,
  );

  useEffect(() => {
    const load = async () => {
      try {
        const session = await getSession();
        if (!session) {
          window.location.href = "/signin";
          return;
        }
        await ensureProfile(
          session.user.id,
          session.user.user_metadata?.full_name || session.user.email || "Member",
        );
        await acceptInvitesForUser(session.user.id, session.user.email);
        const team = await ensureTeamForUser(session.user.id);
        const dashboard = await fetchDashboardData({
          teamId: team.id,
          userId: session.user.id,
        });
        setProjectsData(dashboard.projects);
        setVersionsData(dashboard.versions);
        setCommentsData(dashboard.comments);
        setActivityData(dashboard.activity);
      } catch (error) {
        console.error("Failed to load dashboard data", error);
      }
    };
    load();
  }, []);

  const latestVersion = useCallback(
    (versions: VersionRow[], projectId: string) =>
      versions
        .filter((version) => version.project_id === projectId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0],
    [],
  );

  const projectStatus = useCallback(
    (project: ProjectRow, versions: VersionRow[], comments: CommentRow[]) => {
      const currentVersion = latestVersion(versions, project.id);
      if (!currentVersion) return "Waiting";
      if (currentVersion.approved_at) return "Approved";
      const hasOpen = comments.some(
        (comment) =>
          comment.project_id === project.id &&
          comment.version_id === currentVersion.id &&
          comment.state === "Open",
      );
      return hasOpen ? "Needs action" : "Waiting";
    },
    [latestVersion],
  );

  const isApprovedRecent = useCallback((version: VersionRow | undefined) => {
    if (!version?.approved_at) return false;
    const approvedAt = new Date(version.approved_at).getTime();
    const now = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    return now - approvedAt <= weekMs;
  }, []);

  const projects = useMemo(() => {
    return projectsData.map((project) => {
      const status = projectStatus(project, versionsData, commentsData);
      const currentVersion = latestVersion(versionsData, project.id);
      const activity = currentVersion
        ? `${currentVersion.label} • updated ${currentVersion.created_at.split("T")[0]}`
        : "No versions yet";
      const action =
        status === "Needs action"
          ? "Respond"
          : status === "Approved"
            ? "Share"
            : "Review";
      return {
        name: project.name,
        milestone: project.milestone,
        activity,
        status,
        approvedRecent: isApprovedRecent(currentVersion),
        action,
        href: `/app/projects/${project.slug}`,
      };
    });
  }, [commentsData, isApprovedRecent, latestVersion, projectStatus, projectsData, versionsData]);

  const statusItems = useMemo(() => {
    const counts = projects.reduce(
      (acc, project) => {
        if (project.status === "Needs action") acc.needsAction += 1;
        if (project.status === "Waiting") acc.waiting += 1;
        if (project.approvedRecent) acc.approved += 1;
        return acc;
      },
      { needsAction: 0, waiting: 0, approved: 0 },
    );
    return [
      { id: "needs", label: "Needs your action", count: counts.needsAction },
      { id: "waiting", label: "Waiting on client", count: counts.waiting },
      { id: "approved", label: "Approved this week", count: counts.approved },
    ] as const;
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (!statusFilter) return projects;
    if (statusFilter === "approved") {
      return projects.filter((project) => project.approvedRecent);
    }
    if (statusFilter === "needs") {
      return projects.filter((project) => project.status === "Needs action");
    }
    return projects.filter((project) => project.status === "Waiting");
  }, [projects, statusFilter]);

  const activityItems = useMemo(() => {
    return activityData.slice(0, 6);
  }, [activityData]);

  const handleRowClick = useCallback((href: string) => {
    window.location.href = href;
  }, []);

  const handleRowAction = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  }, []);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-5xl flex-col gap-12 px-6 py-16 sm:px-10">
        <header className="flex items-center justify-between">
          <div className="text-lg font-semibold uppercase tracking-wide text-zinc-600">
            Cutnote
          </div>
          <div className="flex items-center gap-3">
            <a
              className="cursor-pointer text-sm font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1.5 -mx-2 -my-1.5"
              href="/app/team"
            >
              Team
            </a>
            <a
              className="cursor-pointer inline-flex h-10 items-center justify-center rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-800"
              href="/new-project"
            >
              + New Project
            </a>
          </div>
        </header>

        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
              Status & momentum
            </h1>
            {statusFilter ? (
              <button
                className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                type="button"
                onClick={() => setStatusFilter(null)}
              >
                Clear filter
              </button>
            ) : null}
          </div>
          <div className="flex flex-col gap-2 text-sm text-zinc-700">
            {statusItems.length ? (
              statusItems.map((item) => (
<button
                      key={item.label}
                      className={`cursor-pointer flex items-center justify-between rounded-xl border px-4 py-3 text-left transition hover:bg-zinc-100 ${
                    statusFilter === item.id
                      ? "border-zinc-300 bg-zinc-100"
                      : "border-zinc-200 bg-white"
                  }`}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                >
                  <span
                    className={`flex items-center gap-2 ${
                      statusFilter === item.id ? "font-semibold text-zinc-900" : "text-zinc-900"
                    }`}
                  >
                    {item.label}
                    <span className="text-zinc-400">›</span>
                  </span>
                  <span className="text-zinc-600">{item.count}</span>
                </button>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-3 text-zinc-500">
                Nothing needs your attention right now.
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold tracking-tight">Active projects</h2>
          <div className="flex flex-col divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white">
            {filteredProjects.length ? (
              filteredProjects.map((project) => (
                <div
                  key={project.name}
                  className="flex cursor-pointer flex-col gap-3 px-5 py-4 transition hover:bg-zinc-50 sm:flex-row sm:items-center sm:justify-between"
                  onClick={() => handleRowClick(project.href)}
                >
                  <div className="relative z-10">
                    <p className="text-sm font-medium text-zinc-900">{project.name}</p>
                    <p className="text-xs text-zinc-500">{project.milestone}</p>
                  </div>
                  <p className="relative z-10 text-xs text-zinc-400">{project.activity}</p>
                  <div className="relative z-10 flex items-center gap-3">
                    <span
                      className={`rounded-full border px-3 py-1 text-xs ${statusStyles[project.status]}`}
                    >
                      {project.status}
                    </span>
                    <button
                      className="cursor-pointer rounded-full border border-zinc-200 bg-white px-4 py-1.5 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100"
                      onClick={handleRowAction}
                      type="button"
                    >
                      {project.action}
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="px-5 py-6 text-sm text-zinc-500">
                No projects match this filter.
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold tracking-tight">Recent activity</h2>
          <div className="flex flex-col gap-2 text-sm text-zinc-600">
            {activityItems.length ? (
              activityItems.map((item) => (
                <div key={item.id} className="rounded-xl border border-zinc-200 bg-white px-4 py-3">
                  {item.text}
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-3 text-zinc-500">
                No recent activity in the last 72 hours.
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
