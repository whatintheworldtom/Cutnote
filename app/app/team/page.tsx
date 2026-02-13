"use client";

import { FormEvent, useEffect, useState } from "react";

import {
  acceptInvitesForUser,
  ensureProfile,
  ensureTeamForUser,
  fetchTeamInvites,
  fetchTeamMembers,
  fetchTeamProjects,
  getSession,
  inviteMember,
  TeamInviteRow,
  TeamMemberRow,
  TeamRole,
  ProjectRole,
  updateMemberRole,
  removeMember,
  TeamRow,
  ProjectRow,
} from "@/lib/supabaseData";

const roles: TeamRole[] = ["owner", "member"];
const projectRoles: ProjectRole[] = ["owner", "editor", "reviewer"];

export default function TeamPage() {
  const [team, setTeam] = useState<TeamRow | null>(null);
  const [members, setMembers] = useState<(TeamMemberRow & { display_name?: string })[]>([]);
  const [invites, setInvites] = useState<TeamInviteRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<TeamRole>("member");
  const [projectRole, setProjectRole] = useState<ProjectRole>("editor");
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const load = async () => {
      const session = await getSession();
      if (!session) {
        window.location.href = "/signin";
        return;
      }
      await acceptInvitesForUser(session.user.id, session.user.email);
      await ensureProfile(
        session.user.id,
        session.user.user_metadata?.full_name || session.user.email || "Member",
      );
      const teamRow = await ensureTeamForUser(session.user.id);
      setTeam(teamRow);
      setMembers(await fetchTeamMembers(teamRow.id));
      setInvites(await fetchTeamInvites(teamRow.id));
      const teamProjects = await fetchTeamProjects(teamRow.id);
      setProjects(teamProjects);
      if (!selectedProjects.length && teamProjects.length) {
        setSelectedProjects([teamProjects[0].id]);
      }
    };
    load().catch((error) => console.error("Failed to load team", error));
  }, []);

  const handleInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!team || !email.trim()) return;
    setLoading(true);
    try {
      const session = await getSession();
      if (!session) return;
      await inviteMember({
        teamId: team.id,
        email: email.trim().toLowerCase(),
        role,
        projectIds: selectedProjects,
        projectRole,
        invitedBy: session.user.id,
      });
      setEmail("");
      setInvites(await fetchTeamInvites(team.id));
    } catch (error) {
      console.error("Failed to invite member", error);
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (member: TeamMemberRow, nextRole: TeamRole) => {
    try {
      const updated = await updateMemberRole({ memberId: member.id, role: nextRole });
      setMembers((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (error) {
      console.error("Failed to update role", error);
    }
  };

  const handleRemove = async (member: TeamMemberRow) => {
    try {
      await removeMember(member.id);
      setMembers((prev) => prev.filter((item) => item.id !== member.id));
    } catch (error) {
      console.error("Failed to remove member", error);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-10 px-6 py-16 sm:px-10">
        <header className="flex items-center justify-between">
          <a className="cursor-pointer text-lg font-semibold uppercase tracking-wide text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Cutnote
          </a>
          <a className="cursor-pointer text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Back to dashboard
          </a>
        </header>

        <section className="flex flex-col gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Team</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {team?.name ?? "Your team"}
          </h1>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6">
          <h2 className="text-lg font-semibold">Invite member</h2>
          <form className="mt-4 flex flex-col gap-4" onSubmit={handleInvite}>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                className="h-10 flex-1 rounded-full border border-zinc-200 bg-white px-4 text-sm outline-none transition focus:border-zinc-400"
                type="email"
                placeholder="email@studio.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <select
                className="cursor-pointer h-10 rounded-full border border-zinc-200 bg-white px-4 text-sm transition hover:bg-zinc-50"
                value={role}
                onChange={(event) => setRole(event.target.value as TeamRole)}
              >
                {roles.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50/60 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-medium text-zinc-900">Project access</p>
                  <p className="text-xs text-zinc-500">
                    Choose project(s) and their role. Leave empty for team-only access.
                  </p>
                </div>
                <select
                  className="cursor-pointer h-9 rounded-full border border-zinc-200 bg-white px-3 text-xs transition hover:bg-zinc-50"
                  value={projectRole}
                  onChange={(event) => setProjectRole(event.target.value as ProjectRole)}
                >
                  {projectRoles.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-3 grid gap-2 text-sm">
                {projects.length ? (
                  projects.map((project) => {
                    const checked = selectedProjects.includes(project.id);
                    return (
                      <label key={project.id} className="cursor-pointer flex items-center gap-2 hover:bg-zinc-50 rounded-lg px-2 py-1 -mx-2 -my-1 transition">
                        <input
                          className="h-4 w-4 rounded border-zinc-300 text-zinc-900"
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            if (event.target.checked) {
                              setSelectedProjects((prev) => [...prev, project.id]);
                            } else {
                              setSelectedProjects((prev) =>
                                prev.filter((item) => item !== project.id),
                              );
                            }
                          }}
                        />
                        <span className="text-zinc-700">{project.name}</span>
                      </label>
                    );
                  })
                ) : (
                  <p className="text-xs text-zinc-500">No projects yet.</p>
                )}
              </div>
            </div>
            <button
              className="cursor-pointer h-10 rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
              type="submit"
              disabled={loading}
            >
              Invite
            </button>
          </form>
          {invites.length ? (
            <div className="mt-4 text-xs text-zinc-500">
              {invites.length} pending invite{invites.length > 1 ? "s" : ""}.
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6">
          <h2 className="text-lg font-semibold">Members</h2>
          <div className="mt-4 flex flex-col divide-y divide-zinc-200">
            {members.map((member) => (
              <div key={member.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium text-zinc-900">
                    {member.display_name ?? "Member"}
                  </p>
                  <p className="text-xs text-zinc-500">{member.role}</p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    className="cursor-pointer h-9 rounded-full border border-zinc-200 bg-white px-3 text-xs transition hover:bg-zinc-50"
                    value={member.role}
                    onChange={(event) => handleRoleChange(member, event.target.value as TeamRole)}
                  >
                    {roles.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <button
                    className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                    type="button"
                    onClick={() => handleRemove(member)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
