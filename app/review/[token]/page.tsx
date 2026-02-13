"use client";

import { use, useEffect, useMemo, useRef, useState } from "react";

import { CommentRow, createReviewComment, fetchReviewLink } from "@/lib/supabaseData";

const formatTimecode = (value: number) => {
  const totalMs = Math.max(0, Math.floor(value * 1000));
  const minutes = Math.floor(totalMs / 60000);
  const seconds = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(
    ms,
  ).padStart(3, "0")}`;
};

const parseTimecode = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  const [minPart, secPartRaw] = trimmed.split(":");
  const minutes = Number(minPart);
  if (!Number.isFinite(minutes)) return 0;
  const [secPart, msPart] = (secPartRaw ?? "0").split(".");
  const seconds = Number(secPart);
  const ms = Number((msPart ?? "0").padEnd(3, "0").slice(0, 3));
  if (!Number.isFinite(seconds) || !Number.isFinite(ms)) return 0;
  return Math.max(0, minutes * 60 + seconds + ms / 1000);
};

export default function ReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [projectName, setProjectName] = useState("");
  const [versionLabel, setVersionLabel] = useState("");
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [playhead, setPlayhead] = useState("00:00.000");
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [newCommentText, setNewCommentText] = useState("");
  const [newCommentTime, setNewCommentTime] = useState("00:00.000");
  const [manualTime, setManualTime] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [pinRequired, setPinRequired] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [unlockAttempt, setUnlockAttempt] = useState(0);

  useEffect(() => {
    const load = async () => {
      setFetchError(null);
      const pinToUse = unlockAttempt > 0 ? pin : null;
      try {
        const data = await fetchReviewLink(token, pinToUse);
        setProjectName(data.project.name);
        setVersionLabel(`${data.version.label} • ${data.version.title}`);
        setVideoUrl(data.videoUrl ?? null);
        setComments(data.comments ?? []);
        setPinRequired(false);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to load review.";
        if (message === "PIN_REQUIRED" || message === "INVALID_PIN") {
          setPinRequired(true);
          setStatus(
            message === "INVALID_PIN" ? "Incorrect PIN. Try again." : "PIN required.",
          );
        } else {
          setFetchError(message);
          setStatus(message);
        }
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token, unlockAttempt]);

  const visibleComments = useMemo(
    () => comments.slice().sort((a, b) => a.created_at.localeCompare(b.created_at)),
    [comments],
  );

  const handleAddComment = async () => {
    if (!newCommentText.trim()) return;
    setStatus(null);
    const timecode = manualTime
      ? newCommentTime
      : formatTimecode(videoRef.current?.currentTime ?? 0);
    try {
      const { comment } = await createReviewComment({
        token,
        time: timecode,
        text: newCommentText.trim(),
        pin: pinRequired ? pin : null,
      });
      setComments((prev) => [...prev, { ...comment, author_name: comment.author_name ?? "Reviewer" }]);
      setNewCommentText("");
      setManualTime(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to add comment.";
      if (message === "PIN_REQUIRED" || message === "INVALID_PIN") {
        setPinRequired(true);
        setStatus(
          message === "INVALID_PIN" ? "Incorrect PIN. Try again." : "PIN required.",
        );
        return;
      }
      setStatus(message);
    }
  };

  const seekToTimecode = (value: string) => {
    const seconds = parseTimecode(value);
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
    }
    setManualTime(false);
    setNewCommentTime(value);
    setPlayhead(value);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-50 text-zinc-900">
        <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-16 sm:px-10">
          <p className="text-sm text-zinc-500">Loading review…</p>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-6 py-16 sm:px-10">
        <header className="flex items-center justify-between">
          <a
            className="cursor-pointer text-lg font-semibold uppercase tracking-wide text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1 inline-block"
            href="/"
          >
            Cutnote
          </a>
        </header>

        {fetchError && !pinRequired ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-6">
            <h2 className="text-lg font-semibold text-amber-800">Unable to load review</h2>
            <p className="mt-2 text-sm text-amber-700">{fetchError}</p>
            <p className="mt-2 text-xs text-amber-600">
              The link may have expired, or the video may not have been uploaded yet. Ask the
              project owner for an updated link.
            </p>
          </section>
        ) : null}

        {pinRequired ? (
          <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Enter PIN</h2>
            <p className="mt-1 text-xs text-zinc-500">
              This review link is protected. Enter the PIN to view the video and add comments.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <input
                className="h-10 flex-1 rounded-full border border-zinc-200 bg-white px-4 text-sm outline-none transition focus:border-zinc-400"
                placeholder="PIN"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setLoading(true);
                  setUnlockAttempt((prev) => prev + 1);
                }
              }}
              />
              <button
                className="cursor-pointer h-10 rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-800"
                type="button"
                onClick={() => {
                  setLoading(true);
                  setUnlockAttempt((prev) => prev + 1);
                }}
              >
                Unlock
              </button>
            </div>
            {status ? <p className="mt-2 text-xs text-zinc-500">{status}</p> : null}
          </section>
        ) : !fetchError ? (
          <>
        <section className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Review</p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{projectName}</h1>
          <p className="text-sm text-zinc-500">{versionLabel}</p>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
          <div className="h-72 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 sm:h-96">
            {videoUrl ? (
              <video
                ref={videoRef}
                className="h-full w-full bg-black object-contain"
                src={videoUrl}
                controls
                onLoadedMetadata={(event) => {
                  const duration = event.currentTarget.duration || 0;
                  setVideoDuration(duration || null);
                }}
                onTimeUpdate={(event) => {
                  const current = event.currentTarget.currentTime || 0;
                  const formatted = formatTimecode(current);
                  setPlayhead(formatted);
                  if (!manualTime) {
                    setNewCommentTime(formatted);
                  }
                }}
              />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-zinc-500">
                <p>Review not available.</p>
                <p className="text-xs">
                  The video may still be processing, or the link may have an issue.
                </p>
              </div>
            )}
          </div>
          {videoDuration ? (
            <div className="mt-3">
              <div className="relative h-2 rounded-full bg-zinc-200">
                {visibleComments.map((comment) => {
                  const seconds = parseTimecode(comment.time);
                  const position = Math.min(
                    100,
                    Math.max(0, (seconds / videoDuration) * 100),
                  );
                  return (
                    <button
                      key={comment.id}
                      className="cursor-pointer absolute top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-zinc-900 transition hover:scale-110 hover:bg-zinc-700"
                      style={{ left: `calc(${position}% - 4px)` }}
                      type="button"
                      title={`${comment.time} • ${comment.text}`}
                      onClick={() => seekToTimecode(comment.time)}
                    />
                  );
                })}
              </div>
              <div className="mt-2 flex items-center justify-between text-[10px] uppercase tracking-wide text-zinc-400">
                <span>00:00.000</span>
                <span>{formatTimecode(videoDuration)}</span>
              </div>
            </div>
          ) : null}
          <div className="mt-4 flex items-center justify-between text-xs text-zinc-500">
            <span>
              {playhead} / {videoDuration ? formatTimecode(videoDuration) : "00:00.000"}
            </span>
            <span>Comment-only access</span>
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-semibold">Comments</h2>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
            <input
              className="h-9 w-24 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700 outline-none transition focus:border-zinc-400"
              value={newCommentTime}
              onChange={(event) => {
                setManualTime(true);
                setNewCommentTime(event.target.value);
              }}
              placeholder="00:00"
            />
            <input
              className="h-9 flex-1 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700 outline-none transition focus:border-zinc-400"
              value={newCommentText}
              onChange={(event) => setNewCommentText(event.target.value)}
              placeholder="Add a comment"
            />
            <button
              className="cursor-pointer h-9 rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100"
              type="button"
              onClick={handleAddComment}
            >
              Add
            </button>
          </div>
          {status ? <p className="mt-3 text-xs text-zinc-500">{status}</p> : null}
          <div className="mt-4 flex flex-col gap-4 text-sm">
            {visibleComments.length ? (
              visibleComments.map((comment) => (
                <div
                  key={comment.id}
                  className={`cursor-pointer rounded-xl border border-zinc-200 px-5 py-4 transition ${
                    comment.state === "Addressed"
                      ? "bg-white text-zinc-400 hover:border-zinc-300 hover:bg-zinc-50"
                      : "bg-zinc-50 text-zinc-800 hover:border-zinc-300 hover:bg-white"
                  }`}
                  onClick={() => seekToTimecode(comment.time)}
                >
                  <div className="flex items-center justify-between text-xs text-zinc-500">
                    <span>{comment.time}</span>
                    <span className="font-medium text-zinc-600">
                      {comment.author_name ?? "Reviewer"}
                    </span>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed">{comment.text}</p>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-500">
                No comments yet.
              </div>
            )}
          </div>
        </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
