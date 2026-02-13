"use client";

import { FormEvent, useEffect, useState } from "react";

import { createProject, ensureTeamForUser, getSession } from "@/lib/supabaseData";

function slugify(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "");
}

export default function NewProject() {
  const [teamId, setTeamId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const session = await getSession();
        if (!session) {
          window.location.href = "/signin";
          return;
        }
        const team = await ensureTeamForUser(session.user.id);
        setTeamId(team.id);
        setUserId(session.user.id);
      } catch (error) {
        console.error("Failed to load team", error);
      }
    };
    load();
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!teamId || !userId) return;
    setLoading(true);
    const formData = new FormData(event.currentTarget);
    const name = String(formData.get("projectName") || "").trim();
    const milestone = String(formData.get("milestone") || "Client Review");
    const slug = slugify(name) || `project-${Date.now()}`;
    try {
      const project = await createProject({
        teamId,
        name: name || "Untitled project",
        slug,
        milestone,
        userId,
      });
      window.location.href = `/app/projects/${project.slug}`;
    } catch (error) {
      console.error("Failed to create project", error);
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-lg flex-col gap-8 px-6 py-16 sm:px-10">
        <header className="flex items-center justify-between">
          <a className="cursor-pointer text-lg font-semibold uppercase tracking-wide text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Cutnote
          </a>
          <a className="cursor-pointer text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Back to dashboard
          </a>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6">
          <h1 className="text-2xl font-semibold tracking-tight">New project</h1>
          <p className="mt-2 text-sm text-zinc-600">
            Start a calm review space for a specific project.
          </p>

          <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit}>
            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Project name
              <input
                className="h-11 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400"
                type="text"
                name="projectName"
                placeholder="Launch film"
                required
              />
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Client or team
              <input
                className="h-11 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400"
                type="text"
                name="client"
                placeholder="Acme Studio"
              />
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Current milestone
              <select
                className="cursor-pointer h-11 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400 hover:bg-zinc-50"
                name="milestone"
                defaultValue="Client Review"
              >
                <option>Planning</option>
                <option>Internal Review</option>
                <option>Client Review</option>
                <option>Final Approval</option>
              </select>
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Notes (optional)
              <textarea
                className="min-h-[96px] rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition focus:border-zinc-400"
                name="notes"
                placeholder="Anything your team should know…"
              />
            </label>

            <div className="mt-2 flex items-center gap-3">
              <button
                className="cursor-pointer inline-flex h-11 items-center justify-center rounded-full bg-zinc-900 px-6 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                type="submit"
                disabled={loading}
              >
                {loading ? "Creating..." : "Create project"}
              </button>
              <a
                className="cursor-pointer inline-flex h-11 items-center justify-center rounded-full border border-zinc-200 bg-white px-6 text-sm font-medium text-zinc-900 transition hover:bg-zinc-100"
                href="/app"
              >
                Cancel
              </a>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
}
