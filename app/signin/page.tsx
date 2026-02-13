"use client";

import { FormEvent, useState } from "react";

import { supabase } from "@/lib/supabaseClient";

export default function SignIn() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoading(true);
    setMessage("");
    setError("");

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") || "").trim();
    const password = String(formData.get("password") || "");

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.message);
    } else {
      window.location.href = "/app";
    }

    setLoading(false);
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-md flex-col gap-8 px-6 py-20 sm:px-10">
        <header className="flex items-center justify-between">
          <a
            className="cursor-pointer text-lg font-semibold uppercase tracking-wide text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1"
            href="/"
          >
            Cutnote
          </a>
          <a
            className="cursor-pointer text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1"
            href="/signup"
          >
            Sign up
          </a>
        </header>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6">
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-2 text-sm text-zinc-600">
            Sign in to continue your reviews.
          </p>

          <form className="mt-6 flex flex-col gap-4" onSubmit={handleSubmit}>
            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Email
              <input
                className="h-11 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@studio.com"
                required
              />
            </label>

            <label className="flex flex-col gap-2 text-sm font-medium text-zinc-700">
              Password
              <input
                className="h-11 rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 outline-none transition focus:border-zinc-400"
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder="password"
                required
              />
            </label>

            {error ? (
              <p className="text-sm text-red-600">{error}</p>
            ) : null}
            <button
              className="mt-2 cursor-pointer inline-flex h-11 items-center justify-center rounded-full bg-zinc-900 px-6 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
              type="submit"
              disabled={loading}
            >
              {loading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
