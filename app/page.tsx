export default function Home() {
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-12 px-6 py-20 sm:px-10">
        <header className="flex items-center justify-between">
          <div className="text-lg font-semibold uppercase tracking-wide text-zinc-600">
            Cutnote
          </div>
          <div className="flex items-center gap-2">
            <a
              className="cursor-pointer rounded-full px-4 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900"
              href="/signin"
            >
              Sign in
            </a>
            <a
              className="cursor-pointer rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800"
              href="/signup"
            >
              Sign up
            </a>
          </div>
        </header>

        <section className="flex flex-col gap-6">
          <div className="inline-flex w-fit items-center rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs font-medium text-zinc-600">
            Video review, simplified
          </div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight sm:text-6xl">
            Video review without the clutter.
          </h1>
          <p className="max-w-2xl text-lg leading-8 text-zinc-600">
            A calm, single-surface review tool for creators. Versions, feedback, and approvals
            live together so teams stay focused.
          </p>
          <div className="flex items-center gap-3">
            <a
              className="cursor-pointer inline-flex h-11 items-center justify-center rounded-full bg-zinc-900 px-6 text-sm font-medium text-white transition hover:bg-zinc-800"
              href="/signup"
            >
              Get started
            </a>
            <a
              className="cursor-pointer inline-flex h-11 items-center justify-center rounded-full border border-zinc-200 bg-white px-6 text-sm font-medium text-zinc-900 transition hover:bg-zinc-100"
              href="/signin"
            >
              Sign in
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
