"use client";

import { FormEvent, use, useEffect, useMemo, useRef, useState } from "react";

import {
  approveVersion,
  CommentRow,
  createComment,
  createVersion,
  deleteComment,
  deleteSource,
  ensureProfile,
  ensureTeamForUser,
  fetchProjectBySlug,
  fetchProjectData,
  fetchSources,
  getSession,
  inviteMember,
  ProjectRole,
  ProjectRow,
  SourceRow,
  sendNotification,
  getSourceDownloadUrl,
  downloadSourcesZip,
  getVersionDownloadUrl,
  createReviewLink,
  uploadVersionWithProgress,
  uploadSourceWithProgress,
  requestOptimized,
  updateProjectMilestone,
  updateComment,
  updateCommentState,
  VersionRow,
} from "@/lib/supabaseData";

const milestones = ["Planning", "Internal Review", "Client Review", "Final Approval"];
const projectRoles: ProjectRole[] = ["editor", "reviewer"];

type UploadQueueItem = {
  id: string;
  file: File;
  status: "queued" | "uploading" | "completed" | "failed" | "paused";
  progress: number;
};

function getFileKind(fileName: string): "image" | "video" | "other" {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const images = ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"];
  const videos = ["mp4", "mov", "webm", "avi", "mkv"];
  if (images.includes(ext)) return "image";
  if (videos.includes(ext)) return "video";
  return "other";
}

function SourceThumbnail({ source }: { source: SourceRow }) {
  const [url, setUrl] = useState<string | null>(null);
  const kind = getFileKind(source.file_name);

  useEffect(() => {
    getSourceDownloadUrl(source.storage_path)
      .then(setUrl)
      .catch(() => setUrl(null));
  }, [source.storage_path]);

  if (!url) {
    return (
      <div className="flex aspect-video w-full items-center justify-center rounded-lg bg-zinc-200 text-zinc-400">
        <span className="text-2xl">
          {kind === "image" ? "🖼" : kind === "video" ? "🎬" : "📄"}
        </span>
      </div>
    );
  }

  if (kind === "image") {
    return (
      <img
        src={url}
        alt=""
        className="aspect-video w-full rounded-lg object-cover"
      />
    );
  }

  if (kind === "video") {
    return (
      <video
        src={url}
        preload="metadata"
        muted
        playsInline
        className="aspect-video w-full rounded-lg object-cover"
      />
    );
  }

  return (
    <div className="flex aspect-video w-full items-center justify-center rounded-lg bg-zinc-200 text-zinc-500">
      <span className="text-2xl">📄</span>
    </div>
  );
}

export default function ProjectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const [teamId, setTeamId] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectRow | null>(null);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const [manualTime, setManualTime] = useState(false);
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [versionProgress, setVersionProgress] = useState<number | null>(null);
  const [versionStatus, setVersionStatus] = useState<string | null>(null);
  const [uploadingSource, setUploadingSource] = useState(false);
  const [sourceStatus, setSourceStatus] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const [uploadPaused, setUploadPaused] = useState(false);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadQueueRef = useRef<UploadQueueItem[]>([]);
  const uploadPausedRef = useRef(false);
  const abortIntentRef = useRef<"pause" | "remove" | "cancel_all" | null>(null);
  const currentUploadingIdRef = useRef<string | null>(null);
  const uploadStartTimeRef = useRef<number | null>(null);
  const [etaTick, setEtaTick] = useState(0);
  uploadPausedRef.current = uploadPaused;
  const [downloadingSources, setDownloadingSources] = useState(false);
  const [deletingSourceIds, setDeletingSourceIds] = useState<Set<string>>(new Set());
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<string>>(new Set());
  const [downloadStatus, setDownloadStatus] = useState<string | null>(null);
  const [edgeZipAvailable] = useState(true);
  const [sourceAccessDenied, setSourceAccessDenied] = useState(false);
  const [sourceFilesModalOpen, setSourceFilesModalOpen] = useState(false);
  const [isDraggingOverSources, setIsDraggingOverSources] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareEmail, setShareEmail] = useState("");
  const [shareRole, setShareRole] = useState<ProjectRole>("editor");
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [reviewLinkUrl, setReviewLinkUrl] = useState<string | null>(null);
  const [reviewLinkStatus, setReviewLinkStatus] = useState<string | null>(null);
  const [reviewLinkLoading, setReviewLinkLoading] = useState(false);
  const [reviewLinkPin, setReviewLinkPin] = useState("");
  const [reviewLinkExpiry, setReviewLinkExpiry] = useState("7");
  const [loading, setLoading] = useState(true);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [playhead, setPlayhead] = useState("00:00");
  const [newCommentText, setNewCommentText] = useState("");
  const [newCommentTime, setNewCommentTime] = useState("00:00");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState("");
  const commentRefs = useRef<Record<string, HTMLDivElement | null>>({});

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
        setCurrentUserId(session.user.id);
        await ensureProfile(
          session.user.id,
          session.user.user_metadata?.full_name || session.user.email || "Member",
        );
        const projectData = await fetchProjectBySlug(team.id, slug);
        setProject(projectData);
        const data = await fetchProjectData(projectData.id);
        setVersions(data.versions);
        setComments(data.comments);
        try {
          const sourceRows = await fetchSources(projectData.id);
          setSources(sourceRows);
          setSourceAccessDenied(false);
        } catch (error) {
          console.error("Failed to load sources", error);
          setSources([]);
          setSourceAccessDenied(true);
        }
        setLoading(false);
      } catch (error) {
        console.error("Failed to load project data", error);
        setLoading(false);
      }
    };
    load();
  }, [slug]);

  const sortedVersions = useMemo(
    () => versions.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [versions],
  );
  const activeVersionId = selectedVersionId ?? sortedVersions[0]?.id ?? null;
  const activeVersion = sortedVersions.find((version) => version.id === activeVersionId);
  const visibleComments = useMemo(() => {
    if (!activeVersionId) return [];
    return comments
      .filter((comment) => comment.version_id === activeVersionId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  }, [comments, activeVersionId]);

  const formatTimecode = (value: number) => {
    const totalMs = Math.max(0, Math.floor(value * 1000));
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
      2,
      "0",
    )}.${String(ms).padStart(3, "0")}`;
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

  const seekToTimecode = (value: string, shouldPlay = false) => {
    const seconds = parseTimecode(value);
    if (videoRef.current) {
      videoRef.current.currentTime = seconds;
      if (shouldPlay) {
        videoRef.current.play().catch(() => undefined);
      }
    }
    setManualTime(false);
    setNewCommentTime(value);
    setPlayhead(value);
  };

  useEffect(() => {
    const loadVideo = async () => {
      if (!activeVersion?.video_path) {
        setVideoUrl(null);
        setVideoDuration(null);
        setPlayhead("00:00.000");
        return;
      }
      setVideoLoading(true);
      try {
        const url = await getVersionDownloadUrl(activeVersion.video_path);
        setVideoUrl(url);
        setPlayhead("00:00.000");
        setNewCommentTime("00:00.000");
        setManualTime(false);
      } catch (error) {
        console.error("Failed to load video", error);
        setVideoUrl(null);
      } finally {
        setVideoLoading(false);
      }
    };
    loadVideo();
  }, [activeVersion?.video_path]);

  const handleUploadVersion = async (files: FileList | null) => {
    if (!project || !files?.length) return;
    const file = files[0];
    const allowedTypes = ["video/mp4", "video/quicktime", "video/webm"];
    if (!allowedTypes.includes(file.type)) {
      setVersionStatus("Only .mp4, .mov, or .webm files are supported.");
      return;
    }
    setUploadingVersion(true);
    setVersionProgress(0);
    setVersionStatus("Uploading new version…");
    try {
      const upload = await uploadVersionWithProgress({
        projectId: project.id,
        file,
        onProgress: (percent) => {
          setVersionProgress(percent);
          setVersionStatus(`Uploading • ${percent}%`);
        },
      });
      const title = file.name.replace(/\.[^/.]+$/, "");
      const version = await createVersion({
        projectId: project.id,
        title: title || "New version",
        videoPath: upload.path,
        videoName: upload.fileName,
        videoSize: upload.fileSize,
      });
      setVersions((prev) => [version, ...prev]);
      setSelectedVersionId(version.id);
      setVersionStatus("Version uploaded.");
      sendNotification({
        eventType: "version_uploaded",
        projectId: project.id,
        projectName: project.name,
        versionLabel: version.label,
      }).catch(() => {});
    } catch (error) {
      console.error("Failed to upload version", error);
      const message =
        error instanceof Error ? error.message : "Upload failed. Please try again.";
      setVersionStatus(message);
    } finally {
      setUploadingVersion(false);
      setVersionProgress(null);
    }
  };

  const handleMilestoneChange = (value: string) => {
    const run = async () => {
      if (!project) return;
      const updated = await updateProjectMilestone({ projectId: project.id, milestone: value });
      setProject(updated);
    };
    run().catch((error) => console.error("Failed to update milestone", error));
  };

  const handleApprove = () => {
    const run = async () => {
      if (!project || !activeVersionId || !activeVersion || !teamId) return;
      const updated = await approveVersion({
        projectId: project.id,
        versionId: activeVersionId,
        label: activeVersion.label,
        projectName: project.name,
        teamId,
      });
      setVersions((prev) =>
        prev.map((version) => (version.id === updated.id ? updated : version)),
      );
      sendNotification({
        eventType: "version_approved",
        projectId: project.id,
        projectName: project.name,
        versionLabel: activeVersion.label,
      }).catch(() => {});
    };
    run().catch((error) => console.error("Failed to approve version", error));
  };

  const handleAddComment = () => {
    const run = async () => {
      if (!project || !activeVersionId || !newCommentText.trim()) return;
      const currentTime = videoRef.current?.currentTime ?? 0;
      const timecode = manualTime ? newCommentTime : formatTimecode(currentTime);
      const comment = await createComment({
        projectId: project.id,
        versionId: activeVersionId,
        time: timecode || "00:00.000",
        text: newCommentText.trim(),
      });
      setComments((prev) => [comment, ...prev]);
      setNewCommentText("");
      setManualTime(false);
      sendNotification({
        eventType: "comment_added",
        projectId: project.id,
        projectName: project.name,
        versionLabel: activeVersion?.label,
        commentText: newCommentText.trim(),
      }).catch(() => {});
    };
    run().catch((error) => console.error("Failed to add comment", error));
  };

  const handleToggleComment = (comment: CommentRow) => {
    const run = async () => {
      const nextState = comment.state === "Open" ? "Addressed" : "Open";
      const updated = await updateCommentState({
        commentId: comment.id,
        state: nextState,
      });
      setComments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
    };
    run().catch((error) => console.error("Failed to update comment", error));
  };

  const canEditComment = (comment: CommentRow) =>
    currentUserId && comment.created_by === currentUserId;

  const handleStartEditComment = (comment: CommentRow) => {
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.text);
  };

  const handleSaveEditComment = () => {
    if (!editingCommentId || !editingCommentText.trim()) return;
    const run = async () => {
      const updated = await updateComment({
        commentId: editingCommentId,
        text: editingCommentText.trim(),
      });
      setComments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setEditingCommentId(null);
      setEditingCommentText("");
    };
    run().catch((error) => console.error("Failed to update comment", error));
  };

  const handleCancelEditComment = () => {
    setEditingCommentId(null);
    setEditingCommentText("");
  };

  const handleDeleteComment = (comment: CommentRow) => {
    if (!confirm("Delete this comment?")) return;
    const run = async () => {
      await deleteComment(comment.id);
      setComments((prev) => prev.filter((item) => item.id !== comment.id));
    };
    run().catch((error) => console.error("Failed to delete comment", error));
  };

  const handleJumpNextOpen = () => {
    const openComments = visibleComments.filter((comment) => comment.state === "Open");
    if (!openComments.length) return;
    const next = openComments[0];
    const node = commentRefs.current[next.id];
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    seekToTimecode(next.time, true);
  };

  const updateUploadQueue = (updater: (prev: UploadQueueItem[]) => UploadQueueItem[]) => {
    setUploadQueue((prev) => {
      const next = updater(prev);
      uploadQueueRef.current = next;
      return next;
    });
  };

  useEffect(() => {
    const uploading = uploadQueue.some((q) => q.status === "uploading");
    if (!uploading) return;
    const id = setInterval(() => setEtaTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [uploadQueue]);

  const processUploadQueue = useRef<(() => void) | null>(null);
  processUploadQueue.current = async () => {
    if (!project) return;
    const queue = uploadQueueRef.current;
    const idx = queue.findIndex((q) => q.status === "queued" || q.status === "paused");
    if (idx === -1) {
      setUploadingSource(false);
      setUploadProgress(null);
      setSourceStatus(null);
      uploadStartTimeRef.current = null;
      return;
    }
    if (uploadPausedRef.current) return;

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    currentUploadingIdRef.current = queue[idx].id;
    abortIntentRef.current = null;

    updateUploadQueue((prev) =>
      prev.map((q, i) => (i === idx ? { ...q, status: "uploading" as const, progress: 0 } : q)),
    );
    uploadStartTimeRef.current = Date.now();

    try {
      const uploaded = await uploadSourceWithProgress({
        projectId: project.id,
        file: queue[idx].file,
        signal: controller.signal,
        onProgress: (percent) => {
          updateUploadQueue((prev) =>
            prev.map((q, i) => (i === idx ? { ...q, progress: percent } : q)),
          );
          setUploadProgress(percent);
        },
      });
      requestOptimized(uploaded.id, { delayMs: 300 }).catch((error) =>
        console.error("Failed to generate optimized copy", error),
      );
      setSources((prev) => [uploaded, ...prev]);
      updateUploadQueue((prev) =>
        prev.map((q, i) => (i === idx ? { ...q, status: "completed" as const, progress: 100 } : q)),
      );
      setSourceStatus(`Uploaded ${queue[idx].file.name}`);
      currentUploadingIdRef.current = null;
      uploadStartTimeRef.current = null;
      setTimeout(() => processUploadQueue.current?.(), 0);
    } catch (error) {
      uploadAbortRef.current = null;
      uploadStartTimeRef.current = null;
      const itemId = queue[idx].id;
      currentUploadingIdRef.current = null;
      if (error instanceof DOMException && error.name === "AbortError") {
        const intent = abortIntentRef.current;
        abortIntentRef.current = null;
        if (intent === "cancel_all") return;
        if (intent === "remove") {
          updateUploadQueue((prev) => prev.filter((q) => q.id !== itemId));
          setSourceStatus("Removed from queue");
          setTimeout(() => processUploadQueue.current?.(), 0);
        } else {
          updateUploadQueue((prev) =>
            prev.map((q, i) => (i === idx ? { ...q, status: "paused" as const } : q)),
          );
          setSourceStatus("Paused");
        }
        return;
      }
      console.error("Failed to upload source file", error);
      updateUploadQueue((prev) =>
        prev.map((q, i) => (i === idx ? { ...q, status: "failed" as const } : q)),
      );
      setSourceStatus(
        error instanceof Error ? error.message : "Upload failed. Please try again.",
      );
      setTimeout(() => processUploadQueue.current?.(), 0);
    }
  };

  const handleUploadSource = (files: FileList | null) => {
    if (!project || !files?.length) return;
    const fileList = Array.from(files);
    const newItems: UploadQueueItem[] = fileList.map((file) => ({
      id: crypto.randomUUID(),
      file,
      status: "queued" as const,
      progress: 0,
    }));
    const nextQueue = [...newItems, ...uploadQueueRef.current];
    uploadQueueRef.current = nextQueue;
    setUploadQueue(nextQueue);
    setUploadingSource(true);
    if (nextQueue.length === newItems.length) {
      setUploadPaused(false);
    }
    setSourceStatus(`Queued ${fileList.length} file${fileList.length > 1 ? "s" : ""}`);
    processUploadQueue.current?.();
  };

  const handlePauseUploads = () => {
    setUploadPaused(true);
    uploadAbortRef.current?.abort();
    setSourceStatus("Paused");
  };

  const handleResumeUploads = () => {
    setUploadPaused(false);
    setSourceStatus("Resuming…");
    processUploadQueue.current?.();
  };

  const handleCancelAllUploads = () => {
    if (
      !confirm(
        "Cancel all uploads? This will stop the current upload and remove all queued files.",
      )
    )
      return;
    abortIntentRef.current = "cancel_all";
    uploadAbortRef.current?.abort();
    setUploadQueue([]);
    uploadQueueRef.current = [];
    setUploadingSource(false);
    setUploadProgress(null);
    setSourceStatus("All uploads cancelled");
  };

  const handlePauseQueueItem = (itemId: string) => {
    if (currentUploadingIdRef.current !== itemId) return;
    abortIntentRef.current = "pause";
    uploadAbortRef.current?.abort();
    setSourceStatus("Paused");
  };

  const handleRemoveQueueItem = (itemId: string) => {
    if (currentUploadingIdRef.current === itemId) {
      abortIntentRef.current = "remove";
      uploadAbortRef.current?.abort();
    } else {
      updateUploadQueue((prev) => prev.filter((q) => q.id !== itemId));
      setSourceStatus("Removed from queue");
    }
  };

  const handleSourceDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverSources(false);
    const files = e.dataTransfer.files;
    if (files?.length) handleUploadSource(files);
  };

  const handleSourceDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDraggingOverSources(true);
  };

  const handleSourceDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDraggingOverSources(false);
    }
  };

  const handleDownloadAll = async (mode: "originals" | "optimized") => {
    if (!project) return;
    setDownloadingSources(true);
    setSourceStatus(`Preparing ${mode} download…`);
    try {
      if (edgeZipAvailable) {
        const url = await downloadSourcesZip(project.id, mode);
        setDownloadStatus("Downloading ZIP…");
        await downloadFile(url, `${project.slug}-${mode}.zip`);
        setSourceStatus("Download ready.");
        return;
      }
      throw new Error("Edge zip disabled.");
    } catch (error) {
      if (edgeZipAvailable) {
        console.error("Failed to create download", error);
        const message =
          error instanceof Error ? error.message : "Zip failed. Downloading individually.";
        setSourceStatus(message);
      }
      if (mode === "originals") {
        setSourceStatus("Preparing direct downloads…");
        for (const source of sources) {
          const url = await getSourceDownloadUrl(source.storage_path);
          setDownloadStatus(`Downloading ${source.file_name}…`);
          await downloadFile(url, getFileName(source.storage_path, source.file_name));
        }
        setSourceStatus("Downloads ready.");
      } else {
        const optimized = sources.filter(
          (source) => source.optimized_ready && source.optimized_path,
        );
        if (!optimized.length) {
          setSourceStatus("Optimized copies are still preparing.");
        } else {
          setSourceStatus("Preparing direct downloads…");
          for (const source of optimized) {
            const path = source.optimized_path ?? source.storage_path;
            const url = await getSourceDownloadUrl(path);
            setDownloadStatus(`Downloading ${source.file_name}…`);
            await downloadFile(url, getFileName(path, source.file_name));
          }
          setSourceStatus("Downloads ready.");
        }
      }
    } finally {
      setDownloadStatus(null);
      setDownloadingSources(false);
    }
  };

  const handleShareInvite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!project || !shareEmail.trim()) return;
    setShareLoading(true);
    setShareStatus(null);
    try {
      const session = await getSession();
      if (!session) return;
      await inviteMember({
        teamId: project.team_id,
        email: shareEmail.trim().toLowerCase(),
        role: "member",
        projectIds: [project.id],
        projectRole: shareRole,
        invitedBy: session.user.id,
      });
      setShareEmail("");
      setShareStatus("Invite sent.");
    } catch (error) {
      console.error("Failed to share project", error);
      setShareStatus("Invite failed. Please try again.");
    } finally {
      setShareLoading(false);
    }
  };

  const handleCreateReviewLink = async () => {
    if (!project || !activeVersion) return;
    setReviewLinkLoading(true);
    setReviewLinkStatus(null);
    try {
      const session = await getSession();
      if (!session) return;
      const days = reviewLinkExpiry === "never" ? null : Number(reviewLinkExpiry);
      const expiresAt =
        days && Number.isFinite(days)
          ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
          : null;
      const link = await createReviewLink({
        projectId: project.id,
        versionId: activeVersion.id,
        createdBy: session.user.id,
        expiresAt,
        pin: reviewLinkPin.trim() || null,
      });
      const url = `${window.location.origin}/review/${link.token}`;
      setReviewLinkUrl(url);
      setReviewLinkStatus("Review link ready.");
    } catch (error) {
      console.error("Failed to create review link", error);
      setReviewLinkStatus("Failed to create review link.");
    } finally {
      setReviewLinkLoading(false);
    }
  };

  const toggleSourceSelection = (id: string) => {
    setSelectedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleDownloadSelected = async (mode: "originals" | "optimized") => {
    const list =
      mode === "optimized"
        ? sources.filter((source) => source.optimized_ready && source.optimized_path)
        : sources;
    const selected = list.filter((source) => selectedSourceIds.has(source.id));
    if (!selected.length) return;
    setDownloadingSources(true);
    setSourceStatus(`Preparing ${selected.length} download${selected.length > 1 ? "s" : ""}…`);
    try {
      for (const source of selected) {
        const storagePath =
          mode === "optimized" && source.optimized_path
            ? source.optimized_path
            : source.storage_path;
        const url = await getSourceDownloadUrl(storagePath);
        setDownloadStatus(`Downloading ${source.file_name}…`);
        await downloadFile(url, getFileName(storagePath, source.file_name));
      }
      setSourceStatus("Downloads ready.");
      setSelectedSourceIds(new Set());
    } catch (error) {
      console.error("Failed to download selected sources", error);
      setSourceStatus("Download failed. Please try again.");
    } finally {
      setDownloadStatus(null);
      setDownloadingSources(false);
    }
  };

  const optimizedCount = useMemo(
    () => sources.filter((source) => source.optimized_ready).length,
    [sources],
  );

  const handleDownloadSource = async (source: SourceRow) => {
    try {
      const url = await getSourceDownloadUrl(source.storage_path);
      await downloadFile(url, getFileName(source.storage_path, source.file_name));
    } catch (error) {
      console.error("Failed to download source", error);
    }
  };

  const handleDeleteSource = async (source: SourceRow) => {
    if (!confirm(`Delete "${source.file_name}"? It will be permanently removed from your project.`)) return;
    setDeletingSourceIds((prev) => new Set(prev).add(source.id));
    try {
      await deleteSource(source);
      setSources((prev) => prev.filter((s) => s.id !== source.id));
      setSelectedSourceIds((prev) => {
        const next = new Set(prev);
        next.delete(source.id);
        return next;
      });
    } catch (error) {
      console.error("Failed to delete source", error);
    } finally {
      setDeletingSourceIds((prev) => {
        const next = new Set(prev);
        next.delete(source.id);
        return next;
      });
    }
  };

  const handleDeleteSelectedSources = async () => {
    const toDelete = sources.filter((s) => selectedSourceIds.has(s.id));
    if (!toDelete.length) return;
    const message =
      toDelete.length === 1
        ? `Delete "${toDelete[0].file_name}"? It will be permanently removed from your project.`
        : `Delete ${toDelete.length} files? They will be permanently removed from your project.`;
    if (!confirm(message)) return;
    setDeletingSourceIds((prev) => new Set([...prev, ...toDelete.map((s) => s.id)]));
    try {
      for (const source of toDelete) {
        await deleteSource(source);
      }
      setSources((prev) => prev.filter((s) => !selectedSourceIds.has(s.id)));
      setSelectedSourceIds(new Set());
    } catch (error) {
      console.error("Failed to delete sources", error);
    } finally {
      setDeletingSourceIds((prev) => {
        const next = new Set(prev);
        toDelete.forEach((s) => next.delete(s.id));
        return next;
      });
    }
  };

  const formatEta = (seconds: number) => {
    if (seconds <= 0 || !Number.isFinite(seconds)) return "~—";
    const rounded =
      seconds < 15 ? Math.ceil(seconds) : seconds < 60 ? Math.ceil(seconds / 5) * 5 : Math.ceil(seconds / 10) * 10;
    if (rounded < 60) return `~${rounded}s`;
    const m = Math.floor(rounded / 60);
    const s = rounded % 60;
    return s > 0 ? `~${m}m ${s}s` : `~${m}m`;
  };

  const formatBytes = (value: number) => {
    if (!value) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
    return `${(value / 1024 ** index).toFixed(index ? 1 : 0)} ${units[index]}`;
  };

  const getFileName = (storagePath: string, fallback: string) => {
    const parts = storagePath.split("/");
    return parts[parts.length - 1] || fallback;
  };

  const downloadFile = async (url: string, filename: string) => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to download ${filename}.`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-zinc-50 text-zinc-900">
        <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-16 sm:px-10">
          <p className="text-sm text-zinc-500">Loading project…</p>
        </main>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="min-h-screen bg-zinc-50 text-zinc-900">
        <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-16 sm:px-10">
          <h1 className="text-2xl font-semibold tracking-tight">Project not found</h1>
          <a className="cursor-pointer text-sm text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Back to dashboard
          </a>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[radial-gradient(circle_at_top,_rgba(24,24,27,0.08),_transparent_60%)]" />
      <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-10 px-6 py-16 sm:px-10">
        <header className="flex items-center justify-between">
          <a className="cursor-pointer text-lg font-semibold uppercase tracking-wide text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1" href="/app">
            Cutnote
          </a>
          <div className="flex items-center gap-2">
            <button
              className="cursor-pointer rounded-full px-3 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900"
              type="button"
              onClick={() => setShareOpen((prev) => !prev)}
            >
              Share
            </button>
            <a
              className="cursor-pointer text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 -mx-2 -my-1"
              href="/app"
            >
              Back to dashboard
            </a>
          </div>
        </header>

        {shareOpen ? (
          <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Share</h2>
              <button
                className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                type="button"
                onClick={() => setShareOpen(false)}
              >
                Close
              </button>
            </div>
            <form className="mt-4 flex flex-col gap-3 sm:flex-row" onSubmit={handleShareInvite}>
              <input
                className="h-10 flex-1 rounded-full border border-zinc-200 bg-white px-4 text-sm outline-none transition focus:border-zinc-400"
                type="email"
                placeholder="client@email.com"
                value={shareEmail}
                onChange={(event) => setShareEmail(event.target.value)}
              />
              <select
                className="cursor-pointer h-10 rounded-full border border-zinc-200 bg-white px-4 text-sm transition hover:bg-zinc-50"
                value={shareRole}
                onChange={(event) => setShareRole(event.target.value as ProjectRole)}
              >
                {projectRoles.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              <button
                className="cursor-pointer h-10 rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                type="submit"
                disabled={shareLoading}
              >
                Invite
              </button>
            </form>
            {shareStatus ? <p className="mt-3 text-xs text-zinc-500">{shareStatus}</p> : null}
            <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-zinc-900">Public review link</p>
                <button
                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 disabled:cursor-not-allowed disabled:text-zinc-300"
                  type="button"
                  onClick={handleCreateReviewLink}
                  disabled={reviewLinkLoading || !activeVersion}
                >
                  Create link
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                Comment-only access. No account required.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  className="h-9 flex-1 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700"
                  placeholder="Optional PIN"
                  value={reviewLinkPin}
                  onChange={(event) => setReviewLinkPin(event.target.value)}
                />
                <select
                  className="h-9 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700"
                  value={reviewLinkExpiry}
                  onChange={(event) => setReviewLinkExpiry(event.target.value)}
                >
                  <option value="7">Expires in 7 days</option>
                  <option value="1">Expires in 24 hours</option>
                  <option value="30">Expires in 30 days</option>
                  <option value="never">Never expires</option>
                </select>
              </div>
              {reviewLinkStatus ? (
                <p className="mt-2 text-xs text-zinc-500">{reviewLinkStatus}</p>
              ) : null}
              {reviewLinkUrl ? (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    className="h-9 flex-1 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700"
                    readOnly
                    value={reviewLinkUrl}
                  />
                  <button
                    className="cursor-pointer h-9 rounded-full border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100"
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(reviewLinkUrl)}
                  >
                    Copy
                  </button>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="flex flex-col gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
            Project
          </p>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {project.name}
          </h1>
          <div className="flex items-center gap-2 text-sm text-zinc-500">
            <span>Milestone:</span>
            <select
              className="cursor-pointer rounded-full border border-zinc-200 bg-white px-3 py-1 text-sm text-zinc-700 outline-none transition focus:border-zinc-400 hover:bg-zinc-50"
              value={project.milestone}
              onChange={(event) => handleMilestoneChange(event.target.value)}
            >
              {milestones.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[minmax(0,220px)_1fr_minmax(0,260px)]">
          {/* Left: Versions, Source, Approval */}
          <aside className="flex min-w-0 flex-col gap-6 order-3 lg:order-1">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
              <h3 className="text-lg font-semibold">Versions</h3>
              <div className="mt-4 flex flex-col gap-3 text-sm">
                {sortedVersions.length ? (
                  sortedVersions.map((version) => {
                    const isActive = version.id === activeVersionId;
                    return (
                      <button
                        key={version.id}
                        className={`cursor-pointer text-left rounded-xl border px-4 py-3 transition hover:bg-zinc-50 ${
                          isActive
                            ? "border-zinc-300 bg-zinc-50"
                            : "border-zinc-200 bg-white"
                        }`}
                        type="button"
                        onClick={() => setSelectedVersionId(version.id)}
                      >
                        <div className="flex items-center justify-between">
                          <p className="font-medium text-zinc-900">{version.label}</p>
                          <span className="text-xs text-zinc-500">
                            {version.created_at.split("T")[0]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">{version.title}</p>
                      </button>
                    );
                  })
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-500">
                    No versions yet.
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSourceFilesModalOpen(true)}
              className="cursor-pointer w-full rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 text-left min-w-0 transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              <h3 className="text-lg font-semibold">Source files</h3>
              {sourceAccessDenied ? (
                <p className="mt-2 text-xs text-zinc-500">
                  Source files are available to editors and owners.
                </p>
              ) : (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    {sources.length
                      ? `${sources.length} file${sources.length === 1 ? "" : "s"}`
                      : "No files yet"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Click to view and download
                  </p>
                </>
              )}
            </button>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
              <h3 className="text-lg font-semibold">Approval</h3>
              <p className="mt-2 text-sm text-zinc-600">
                Approval is tied to this version.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  className="cursor-pointer inline-flex h-10 items-center justify-center rounded-full bg-zinc-900 px-5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50"
                  type="button"
                  onClick={handleApprove}
                  disabled={!activeVersion || !!activeVersion?.approved_at}
                >
                  {activeVersion?.approved_at ? "Approved" : "Approve version"}
                </button>
                <span className="text-xs text-zinc-500">
                  {activeVersion?.approved_at
                    ? `Approved on ${activeVersion.approved_at?.split("T")[0]}`
                    : "Not approved yet"}
                </span>
              </div>
            </div>
          </aside>

          {/* Center: Video player */}
          <div className="order-1 lg:order-2">
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                    Review space
                  </p>
                  <h2 className="mt-2 text-lg font-semibold">
                    {activeVersion ? `${activeVersion.label} • ${activeVersion.title}` : "No version yet"}
                  </h2>
                  <p className="mt-1 text-xs text-zinc-500">
                    Upload new version (Exported video for review)
                  </p>
                </div>
                <label className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full border border-zinc-200 bg-white px-5 text-sm font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50">
                  Upload new version
                  <input
                    className="hidden"
                    type="file"
                    accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
                    onChange={(event) => handleUploadVersion(event.target.files)}
                    disabled={uploadingVersion}
                  />
                </label>
              </div>
              {versionStatus ? (
                <p className="mt-3 text-xs text-zinc-500">{versionStatus}</p>
              ) : null}
              {versionProgress !== null ? (
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-100">
                  <div
                    className="h-full bg-zinc-900 transition-all"
                    style={{ width: `${versionProgress}%` }}
                  />
                </div>
              ) : null}
              <div className="mt-7 aspect-video w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100">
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
                  <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                    {videoLoading ? "Loading video…" : "Upload a version to review"}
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
                <span>
                  {activeVersion
                    ? `${activeVersion.label} • ${activeVersion.created_at.split("T")[0]}`
                    : "No version yet"}
                </span>
              </div>
              {activeVersion?.approved_at ? (
                <p className="mt-4 text-xs text-zinc-500">
                  This version is approved. Comments are locked.
                </p>
              ) : (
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
                    className="h-9 flex-1 min-w-0 rounded-full border border-zinc-200 bg-white px-3 text-xs text-zinc-700 outline-none transition focus:border-zinc-400 sm:min-w-[200px]"
                    value={newCommentText}
                    onChange={(event) => setNewCommentText(event.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleAddComment();
                      }
                    }}
                    placeholder="Add a comment"
                    disabled={!activeVersion || !!activeVersion?.approved_at}
                  />
                  <button
                    className="cursor-pointer h-9 rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50"
                    type="button"
                    onClick={handleAddComment}
                    disabled={!activeVersion || !!activeVersion?.approved_at}
                  >
                    Add
                  </button>
                </div>
              )}
            </section>
          </div>

          {/* Right: Comments (scrollable) */}
          <aside className="flex flex-col gap-6 order-2 lg:order-3">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 sm:p-6 flex flex-col max-h-[calc(100vh-12rem)]">
              <div className="flex items-center justify-between shrink-0">
                <h3 className="text-lg font-semibold">Comments</h3>
                <button
                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 disabled:cursor-not-allowed disabled:text-zinc-300 shrink-0"
                  type="button"
                  onClick={handleJumpNextOpen}
                  disabled={!visibleComments.some((comment) => comment.state === "Open")}
                >
                  Jump to next open
                </button>
              </div>
              {activeVersion?.approved_at ? (
                <p className="mt-3 text-xs text-zinc-500 shrink-0">
                  This version is approved. Comments are locked.
                </p>
              ) : null}
              <div className="mt-4 flex flex-1 min-h-0 flex-col gap-4 overflow-y-auto pr-2 text-sm">
                {visibleComments.length ? (
                  visibleComments.map((comment) => (
                    <div
                      key={comment.id}
                      ref={(node) => {
                        commentRefs.current[comment.id] = node;
                      }}
                      onClick={() => !editingCommentId && seekToTimecode(comment.time)}
                      className={`cursor-pointer rounded-xl border border-zinc-200 px-5 py-4 transition shrink-0 ${
                        comment.state === "Addressed"
                          ? "bg-white text-zinc-400 hover:border-zinc-300 hover:bg-zinc-50"
                          : "bg-zinc-50 text-zinc-800 hover:border-zinc-300 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs text-zinc-500">
                        <span>{comment.time}</span>
                        <span className="font-medium text-zinc-600">
                          {comment.author_name ?? "Unknown"}
                        </span>
                      </div>
                      {editingCommentId === comment.id ? (
                        <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-zinc-400"
                            value={editingCommentText}
                            onChange={(e) => setEditingCommentText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.shiftKey) {
                                e.preventDefault();
                                handleSaveEditComment();
                              }
                              if (e.key === "Escape") handleCancelEditComment();
                            }}
                            autoFocus
                          />
                          <div className="mt-3 flex gap-2">
                            <button
                              type="button"
                              onClick={handleSaveEditComment}
                              className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={handleCancelEditComment}
                              className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p
                            className={`mt-3 text-sm leading-relaxed ${
                              comment.state === "Addressed" ? "truncate" : ""
                            }`}
                          >
                            {comment.text}
                          </p>
                          <div className="mt-4 flex flex-wrap items-center gap-2">
                            <button
                              className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1 disabled:cursor-not-allowed disabled:text-zinc-300"
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleToggleComment(comment);
                              }}
                              disabled={!!activeVersion?.approved_at}
                            >
                              {comment.state === "Open" ? "Mark addressed" : "Reopen"}
                            </button>
                            {canEditComment(comment) && !activeVersion?.approved_at ? (
                              <>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleStartEditComment(comment);
                                  }}
                                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleDeleteComment(comment);
                                  }}
                                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 rounded-full px-2 py-1"
                                >
                                  Delete
                                </button>
                              </>
                            ) : null}
                          </div>
                        </>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-500">
                    No comments on this version yet.
                  </div>
                )}
              </div>
            </div>
          </aside>
        </section>
      </main>

      {sourceFilesModalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSourceFilesModalOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-6 py-4">
              <h2 className="text-lg font-semibold">Source files</h2>
              <button
                type="button"
                onClick={() => setSourceFilesModalOpen(false)}
                className="cursor-pointer rounded-full p-2 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {sourceAccessDenied ? (
              <div className="p-6 text-sm text-zinc-500">
                Source files are available to editors and owners.
              </div>
            ) : (
              <div
                className={`relative ${isDraggingOverSources ? "ring-2 ring-inset ring-zinc-900 ring-offset-2 rounded-xl" : ""}`}
                onDragOver={handleSourceDragOver}
                onDragLeave={handleSourceDragLeave}
                onDrop={handleSourceDrop}
              >
                {isDraggingOverSources ? (
                  <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-zinc-900/10">
                    <p className="rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-900 shadow-lg">
                      Drop files to upload
                    </p>
                  </div>
                ) : null}
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 px-6 py-4">
                  <label className="inline-flex h-9 cursor-pointer items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100">
                    Upload originals
                    <input
                      className="hidden"
                      type="file"
                      multiple
                      onChange={(event) => handleUploadSource(event.target.files)}
                    />
                  </label>
                  {uploadQueue.length > 0 && !uploadPaused ? (
                    <button
                      type="button"
                      onClick={handlePauseUploads}
                      disabled={
                        !uploadQueue.some(
                          (q) => q.status === "queued" || q.status === "uploading",
                        )
                      }
                      className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Pause all
                    </button>
                  ) : null}
                  {uploadQueue.length > 0 && uploadPaused ? (
                    <button
                      type="button"
                      onClick={handleResumeUploads}
                      disabled={
                        !uploadQueue.some(
                          (q) => q.status === "queued" || q.status === "paused",
                        )
                      }
                      className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Resume
                    </button>
                  ) : null}
                  {uploadQueue.some(
                    (q) =>
                      q.status === "queued" || q.status === "uploading" || q.status === "paused",
                  ) ? (
                    <button
                      type="button"
                      onClick={handleCancelAllUploads}
                      className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-red-200 bg-white px-4 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      Cancel all uploads
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => handleDownloadAll("originals")}
                    disabled={downloadingSources || sources.length === 0}
                    className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Download all (originals)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadAll("optimized")}
                    disabled={downloadingSources || optimizedCount === 0}
                    className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Download all (optimized)
                  </button>
                  {selectedSourceIds.size > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDownloadSelected("originals")}
                        disabled={downloadingSources}
                        className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full bg-zinc-900 px-4 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Download selected (originals)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSelected("optimized")}
                        disabled={
                          downloadingSources ||
                          !sources.some(
                            (s) =>
                              selectedSourceIds.has(s.id) &&
                              s.optimized_ready &&
                              s.optimized_path,
                          )
                        }
                        className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full bg-zinc-900 px-4 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Download selected (optimized)
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedSources}
                        disabled={[...selectedSourceIds].some((id) => deletingSourceIds.has(id))}
                        className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-red-200 bg-white px-4 text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Delete selected
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedSourceIds(new Set())}
                        className="cursor-pointer inline-flex h-9 items-center justify-center rounded-full border border-zinc-200 bg-white px-4 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100"
                      >
                        Clear selection
                      </button>
                    </>
                  ) : null}
                </div>

                {uploadQueue.length > 0 ? (
                  <div className="border-b border-zinc-200 px-6 py-4">
                    <p className="mb-3 text-xs font-medium text-zinc-600">Upload queue</p>
                    <div className="max-h-40 space-y-2 overflow-y-auto">
                      {uploadQueue.map((item) => (
                        <div
                          key={item.id}
                          className="group flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm"
                        >
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                              item.status === "completed"
                                ? "bg-emerald-100 text-emerald-800"
                                : item.status === "uploading"
                                  ? "bg-blue-100 text-blue-800"
                                  : item.status === "queued"
                                    ? "bg-zinc-100 text-zinc-600"
                                    : item.status === "paused"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-red-100 text-red-800"
                            }`}
                          >
                            {item.status === "completed"
                              ? "Done"
                              : item.status === "uploading"
                                ? "Uploading"
                                : item.status === "queued"
                                  ? "Queued"
                                  : item.status === "paused"
                                    ? "Paused"
                                    : "Failed"}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-zinc-800">
                            {item.file.name}
                          </span>
                          {item.status === "uploading" ? (
                            <span className="shrink-0 text-xs text-zinc-600">
                              {item.progress}%
                              {uploadStartTimeRef.current &&
                                item.progress >= 15 &&
                                item.progress < 100 &&
                                (() => {
                                  const elapsed =
                                    (Date.now() - uploadStartTimeRef.current!) / 1000;
                                  const remaining =
                                    elapsed * ((100 - item.progress) / item.progress);
                                  return remaining < 600 ? (
                                    <span className="ml-1.5 text-zinc-500">
                                      {formatEta(remaining)}
                                    </span>
                                  ) : null;
                                })()}
                            </span>
                          ) : null}
                          <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                            {item.status === "uploading" ? (
                              <button
                                type="button"
                                onClick={() => handlePauseQueueItem(item.id)}
                                className="cursor-pointer rounded px-2 py-0.5 text-xs font-medium text-amber-600 hover:bg-amber-50"
                              >
                                Pause
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => handleRemoveQueueItem(item.id)}
                              className="cursor-pointer rounded px-2 py-0.5 text-xs font-medium text-red-600 hover:bg-red-50"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {sourceStatus ? (
                      <p className="mt-2 text-xs text-zinc-500">{sourceStatus}</p>
                    ) : null}
                    {uploadQueue.every(
                      (q) => q.status === "completed" || q.status === "failed",
                    ) && uploadQueue.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setUploadQueue([]);
                          uploadQueueRef.current = [];
                        }}
                        className="mt-2 cursor-pointer text-xs font-medium text-zinc-600 transition hover:text-zinc-900"
                      >
                        Clear queue
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {downloadStatus ? (
                  <p className="px-6 py-2 text-xs text-zinc-500">{downloadStatus}</p>
                ) : null}

                <div className="min-h-0 flex-1 overflow-y-auto p-6">
                  {sources.length ? (
                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {sources.map((source) => {
                        const isSelected = selectedSourceIds.has(source.id);
                        return (
                          <div
                            key={source.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => toggleSourceSelection(source.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleSourceSelection(source.id);
                              }
                            }}
                            className={`cursor-pointer rounded-xl border overflow-hidden transition hover:border-zinc-300 ${
                              isSelected
                                ? "ring-2 ring-zinc-900 border-zinc-900 bg-zinc-50"
                                : "border-zinc-200 bg-white"
                            }`}
                          >
                            <SourceThumbnail source={source} />
                            <div className="p-3">
                              <p className="truncate text-sm font-medium text-zinc-900">
                                {source.file_name}
                              </p>
                              <p className="mt-1 text-xs text-zinc-500">
                                Original • {formatBytes(source.file_size)}
                                {source.optimized_ready ? " • Optimized ready" : " • Optimizing…"}
                              </p>
                              <div className="mt-2 flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => handleDownloadSource(source)}
                                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:text-zinc-900"
                                >
                                  Download original
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    source.optimized_path
                                      ? handleDownloadSource({
                                          ...source,
                                          storage_path: source.optimized_path,
                                        })
                                      : null
                                  }
                                  disabled={!source.optimized_ready}
                                  className="cursor-pointer text-xs font-medium text-zinc-600 transition hover:text-zinc-900 disabled:cursor-not-allowed disabled:text-zinc-300"
                                >
                                  Download optimized
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSource(source)}
                                  disabled={deletingSourceIds.has(source.id)}
                                  className="cursor-pointer text-xs font-medium text-red-600 transition hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {deletingSourceIds.has(source.id) ? "Deleting…" : "Delete"}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50/60 py-16 text-center">
                      <p className="text-sm text-zinc-500">No source files yet.</p>
                      <p className="mt-1 text-xs text-zinc-400">
                        Upload originals or drag and drop files here.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
