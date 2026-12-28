/**
 * Tool VIDEO BÀI HỌC (collection `study_videos`, `study_video_progress`, `study_video_events`).
 * Giúp người dùng / agent dễ dàng up file MP4 cục bộ (tự đẩy GitHub Releases CDN + ghi Firestore),
 * quản lý thứ tự bài/tập, gắn Micro-Quiz 5 giây và tra cứu số liệu NCKH RCT 2 nhánh ngay qua MCP.
 */

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { FieldValue } from "firebase-admin/firestore";
import type { DocumentData } from "firebase-admin/firestore";
import type { z } from "zod";
import {
  COLLECTIONS,
  DEFAULT_VIDEO_OWNER_UID,
  DEFAULT_VIDEO_RELEASE_TAG,
  DEFAULT_VIDEO_REPO,
  ResponseFormat,
  WEB_APP_URL,
} from "../constants.js";
import { getFirestore } from "../services/firestore.js";
import { handleError, jsonResult, textResult, toIso, type ToolResult } from "../services/helpers.js";
import {
  DeleteVideoSchema,
  GetVideoSchema,
  ListVideosSchema,
  UpdateVideoSchema,
  UploadVideoSchema,
  VideoResearchStatsSchema,
} from "../schemas.js";

function runGh(args: string[]): string {
  try {
    return execFileSync("gh", args, {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (err: unknown) {
    const e = err as { stderr?: string; message?: string };
    throw new Error(`Lệnh gh thất bại (${args.join(" ")}): ${e.stderr?.trim() || e.message || String(err)}`);
  }
}

function uploadAssetToGitHubRelease(
  repo: string,
  tag: string,
  localFile: string,
  assetName: string,
): string {
  const abs = path.resolve(localFile);
  if (!existsSync(abs)) {
    throw new Error(`Không tìm thấy tệp cục bộ: ${abs}`);
  }

  // Tạo release nếu chưa tồn tại
  try {
    runGh(["release", "view", tag, "--repo", repo]);
  } catch {
    runGh([
      "release",
      "create",
      tag,
      "--repo",
      repo,
      "--title",
      "Kho Video Học Tập Ngắn (Zitthenkne)",
      "--notes",
      "Kho lưu trữ video bài học dọc 9:16 cho tính năng Lướt Video Học trên webhoctap2.",
    ]);
  }

  const stageDir = mkdtempSync(path.join(tmpdir(), "zitthenk-vid-"));
  const stagedPath = path.join(stageDir, assetName);
  try {
    copyFileSync(abs, stagedPath);
    runGh(["release", "upload", tag, stagedPath, "--repo", repo, "--clobber"]);
  } finally {
    rmSync(stageDir, { recursive: true, force: true });
  }

  return `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`;
}

function normalizeVideo(id: string, d: DocumentData) {
  return {
    id,
    userId: d.userId ?? "",
    title: d.title ?? "(không tiêu đề)",
    subject: d.subject ?? "",
    subjectOrder: typeof d.subjectOrder === "number" ? d.subjectOrder : 1,
    lessonId: d.lessonId ?? "",
    lessonTitle: d.lessonTitle ?? "",
    lessonOrder: typeof d.lessonOrder === "number" ? d.lessonOrder : 1,
    episodeOrder: typeof d.episodeOrder === "number" ? d.episodeOrder : 1,
    episodeTotal: typeof d.episodeTotal === "number" ? d.episodeTotal : 1,
    durationSec: typeof d.durationSec === "number" ? d.durationSec : 0,
    summary: d.summary ?? "",
    videoUrl: d.videoUrl ?? "",
    posterUrl: d.posterUrl ?? "",
    claims: Array.isArray(d.claims) ? d.claims : [],
    companionRef: d.companionRef ?? "",
    microQuiz: d.microQuiz ?? null,
    isPublic: d.isPublic === true,
    watchUrl: `${WEB_APP_URL}/features/video-hoc/video-hoc.html?v=${encodeURIComponent(id)}`,
    updatedAt: toIso(d.updatedAt),
  };
}

export function registerVideoTools(server: McpServer): void {
  /* ---------------- video_list ---------------- */
  server.registerTool(
    "video_list",
    {
      title: "Liệt kê video bài học",
      description: `Liệt kê toàn bộ video học ngắn trong study_videos, sắp đúng thứ tự Môn -> Bài -> Tập.

Args:
  - subject (string, optional): lọc theo tên môn học
  - lesson_id (string, optional): lọc theo mã bài
  - public_only (boolean, mặc định false)
  - limit (1-100, mặc định 20), offset (mặc định 0)
  - response_format ('markdown' | 'json')`,
      inputSchema: ListVideosSchema.shape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: z.infer<typeof ListVideosSchema>): Promise<ToolResult> => {
      try {
        const db = getFirestore();
        const snap = await db.collection(COLLECTIONS.STUDY_VIDEOS).get();
        let items = snap.docs.map((d) => normalizeVideo(d.id, d.data()));

        if (params.public_only) items = items.filter((v) => v.isPublic);
        if (params.subject) {
          const needle = params.subject.toLowerCase();
          items = items.filter((v) => v.subject.toLowerCase().includes(needle));
        }
        if (params.lesson_id) {
          items = items.filter((v) => v.lessonId === params.lesson_id);
        }

        items.sort(
          (a, b) =>
            a.subjectOrder - b.subjectOrder ||
            a.subject.localeCompare(b.subject, "vi") ||
            a.lessonOrder - b.lessonOrder ||
            a.episodeOrder - b.episodeOrder,
        );

        const total = items.length;
        const page = items.slice(params.offset, params.offset + params.limit);
        const output = {
          total,
          count: page.length,
          offset: params.offset,
          has_more: total > params.offset + page.length,
          items: page,
        };

        if (params.response_format === ResponseFormat.JSON) return jsonResult(output, "items");
        if (page.length === 0) return textResult("Chưa có video học nào khớp bộ lọc.");
        const lines = [
          `# Kho Video Học (${total} tập)`,
          "",
          ...page.map(
            (v) =>
              `- **${v.subject} › ${v.lessonTitle} — Tập ${v.episodeOrder}/${v.episodeTotal}**: ${v.title} (\`${v.id}\`, ${v.durationSec}s, ${v.isPublic ? "công khai" : "riêng tư"})\n  Link: ${v.watchUrl}`,
          ),
        ];
        return textResult(lines.join("\n"));
      } catch (error) {
        return handleError(error);
      }
    },
  );

  /* ---------------- video_get ---------------- */
  server.registerTool(
    "video_get",
    {
      title: "Xem chi tiết một video học",
      description: "Lấy đầy đủ thông tin (URL, poster, thứ tự, claims, microQuiz) của 1 tập video theo video_id.",
      inputSchema: GetVideoSchema.shape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: z.infer<typeof GetVideoSchema>): Promise<ToolResult> => {
      try {
        const db = getFirestore();
        const snap = await db.collection(COLLECTIONS.STUDY_VIDEOS).doc(params.video_id).get();
        if (!snap.exists) return textResult(`Không tìm thấy video '${params.video_id}'.`, true);
        const item = normalizeVideo(snap.id, snap.data() ?? {});
        if (params.response_format === ResponseFormat.JSON) return jsonResult(item);
        return textResult(
          [
            `# ${item.title} (\`${item.id}\`)`,
            `- **Môn / Bài:** ${item.subject} › ${item.lessonTitle} (Bài ${item.lessonOrder} · Tập ${item.episodeOrder}/${item.episodeTotal})`,
            `- **Thời lượng:** ${item.durationSec}s · **Hiển thị:** ${item.isPublic ? "Công khai" : "Riêng tư"}`,
            `- **Tóm tắt:** ${item.summary || "(trống)"}`,
            `- **MP4:** ${item.videoUrl}`,
            `- **Xem trên web:** ${item.watchUrl}`,
            item.microQuiz ? `- **Micro-Quiz:** ${item.microQuiz.question}` : "- **Micro-Quiz:** chưa gắn",
          ].join("\n"),
        );
      } catch (error) {
        return handleError(error);
      }
    },
  );

  /* ---------------- video_upload ---------------- */
  server.registerTool(
    "video_upload",
    {
      title: "Nạp / Up video bài học lên webhoctap2",
      description: `Đẩy 1 tập video học (.mp4) lên web Lướt Video Học của Zitthenkne trong 1 lệnh duy nhất.
- Truyền \`mp4_path\` (tệp .mp4 trên máy): MCP tự đẩy lên GitHub Release CDN (hỗ trợ stream iOS/Android, không tốn gói Firebase Blaze) rồi ghi metadata vào Firestore \`study_videos/<video_id>\`.
- Hoặc truyền \`video_url\` (HTTPS có sẵn) để đăng ký thẳng vào thư viện.
- Hỗ trợ gắn \`micro_quiz\` 5 giây (Spaced Retrieval) và \`claims\` để đồng bộ với \`/hoc-ket-hop\`.`,
      inputSchema: UploadVideoSchema.shape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: z.infer<typeof UploadVideoSchema>): Promise<ToolResult> => {
      try {
        const repo = params.repo || DEFAULT_VIDEO_REPO;
        const tag = params.release_tag || DEFAULT_VIDEO_RELEASE_TAG;

        let videoUrl = params.video_url || "";
        let uploadedBytes: number | null = null;
        if (!videoUrl) {
          if (!params.mp4_path) {
            return textResult("Thiếu nguồn video: hãy truyền `mp4_path` (đường dẫn file MP4 trên máy) hoặc `video_url`.", true);
          }
          uploadedBytes = statSync(path.resolve(params.mp4_path)).size;
          videoUrl = uploadAssetToGitHubRelease(repo, tag, params.mp4_path, `${params.video_id}.mp4`);
        }

        let posterUrl = params.poster_url || "";
        if (!posterUrl && params.poster_path) {
          const ext = path.extname(params.poster_path).toLowerCase() || ".png";
          posterUrl = uploadAssetToGitHubRelease(repo, tag, params.poster_path, `${params.video_id}-poster${ext}`);
        }

        const db = getFirestore();
        const ref = db.collection(COLLECTIONS.STUDY_VIDEOS).doc(params.video_id);
        const existed = (await ref.get()).exists;
        const payload: Record<string, unknown> = {
          userId: params.user_id || DEFAULT_VIDEO_OWNER_UID,
          title: params.title.trim(),
          subject: params.subject.trim(),
          subjectOrder: params.subject_order,
          lessonId: params.lesson_id.trim(),
          lessonTitle: params.lesson_title.trim(),
          lessonOrder: params.lesson_order,
          episodeOrder: params.episode_order,
          episodeTotal: params.episode_total,
          durationSec: params.duration_sec,
          summary: params.summary.trim(),
          videoUrl,
          posterUrl,
          claims: params.claims,
          companionRef: params.companion_ref.trim(),
          microQuiz: params.micro_quiz ?? null,
          isPublic: params.is_public,
          updatedAt: FieldValue.serverTimestamp(),
        };
        if (!existed) payload.createdAt = FieldValue.serverTimestamp();

        await ref.set(payload, { merge: true });
        const watchUrl = `${WEB_APP_URL}/features/video-hoc/video-hoc.html?v=${encodeURIComponent(params.video_id)}`;
        const result = {
          success: true,
          action: existed ? "updated" : "created",
          videoId: params.video_id,
          videoUrl,
          posterUrl,
          uploadedBytes,
          watchUrl,
        };

        if (params.response_format === ResponseFormat.JSON) return jsonResult(result);
        return textResult(
          [
            `Đã ${existed ? "cập nhật" : "đăng tải"} video **${params.title}** (\`${params.video_id}\`) thành công!`,
            `- **Thứ tự:** ${params.subject} › ${params.lesson_title} · Tập ${params.episode_order}/${params.episode_total}`,
            uploadedBytes ? `- **Dung lượng MP4:** ${(uploadedBytes / 1e6).toFixed(2)} MB` : null,
            `- **Link xem trực tiếp:** ${watchUrl}`,
          ]
            .filter(Boolean)
            .join("\n"),
        );
      } catch (error) {
        return handleError(error);
      }
    },
  );

  /* ---------------- video_update ---------------- */
  server.registerTool(
    "video_update",
    {
      title: "Sửa thông tin hoặc thứ tự video học",
      description: "Cập nhật tiêu đề, thứ tự bài/tập, tóm tắt, micro_quiz hoặc trạng thái công khai của tập video đã có mà không phải up lại file MP4.",
      inputSchema: UpdateVideoSchema.shape,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: z.infer<typeof UpdateVideoSchema>): Promise<ToolResult> => {
      try {
        const db = getFirestore();
        const ref = db.collection(COLLECTIONS.STUDY_VIDEOS).doc(params.video_id);
        const snap = await ref.get();
        if (!snap.exists) return textResult(`Không tìm thấy video '${params.video_id}'.`, true);

        const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
        const map: [keyof typeof params, string][] = [
          ["title", "title"],
          ["subject", "subject"],
          ["subject_order", "subjectOrder"],
          ["lesson_id", "lessonId"],
          ["lesson_title", "lessonTitle"],
          ["lesson_order", "lessonOrder"],
          ["episode_order", "episodeOrder"],
          ["episode_total", "episodeTotal"],
          ["duration_sec", "durationSec"],
          ["summary", "summary"],
          ["video_url", "videoUrl"],
          ["poster_url", "posterUrl"],
          ["claims", "claims"],
          ["companion_ref", "companionRef"],
          ["micro_quiz", "microQuiz"],
          ["is_public", "isPublic"],
        ];
        const changed: string[] = [];
        for (const [inKey, outKey] of map) {
          if (params[inKey] !== undefined) {
            patch[outKey] = params[inKey];
            changed.push(outKey);
          }
        }
        if (changed.length === 0) return textResult("Không có trường nào để cập nhật.", true);

        await ref.set(patch, { merge: true });
        const out = { success: true, videoId: params.video_id, updatedFields: changed };
        return params.response_format === ResponseFormat.JSON
          ? jsonResult(out)
          : textResult(`Đã cập nhật \`${params.video_id}\` (${changed.join(", ")}).`);
      } catch (error) {
        return handleError(error);
      }
    },
  );

  /* ---------------- video_delete ---------------- */
  server.registerTool(
    "video_delete",
    {
      title: "Xóa video bài học khỏi thư viện",
      description: "Xóa document video khỏi Firestore study_videos. Bắt buộc confirm=true.",
      inputSchema: DeleteVideoSchema.shape,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async (params: z.infer<typeof DeleteVideoSchema>): Promise<ToolResult> => {
      try {
        if (!params.confirm) return textResult("Chưa xóa: cần truyền confirm=true để xác nhận.", true);
        const db = getFirestore();
        const ref = db.collection(COLLECTIONS.STUDY_VIDEOS).doc(params.video_id);
        const snap = await ref.get();
        if (!snap.exists) return textResult(`Không tìm thấy video '${params.video_id}'.`, true);
        const title = snap.data()?.title ?? params.video_id;
        await ref.delete();
        return jsonResult({ success: true, videoId: params.video_id, deletedTitle: title });
      } catch (error) {
        return handleError(error);
      }
    },
  );

  /* ---------------- video_research_stats ---------------- */
  server.registerTool(
    "video_research_stats",
    {
      title: "Thống kê NCKH (RCT 2 nhánh) của tính năng Video Học",
      description: "Tổng hợp số liệu ẩn danh so sánh Nhóm Can thiệp (Smart Feed <90% + Đường cong lãng quên) vs Nhóm Chứng (Playlist) từ Firestore.",
      inputSchema: VideoResearchStatsSchema.shape,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (params: z.infer<typeof VideoResearchStatsSchema>): Promise<ToolResult> => {
      try {
        const db = getFirestore();
        const [progSnap, evtSnap] = await Promise.all([
          db.collection(COLLECTIONS.STUDY_VIDEO_PROGRESS).get(),
          db.collection(COLLECTIONS.STUDY_VIDEO_EVENTS).get(),
        ]);

        const init = () => ({
          participants: new Set<string>(),
          records: 0,
          completed: 0,
          earlySkips: 0,
          requeueCompleted: 0,
          hold2xCount: 0,
          totalWatchSec: 0,
          quizAttempts: 0,
          quizCorrect: 0,
        });
        const buckets = { intervention: init(), control: init() };

        for (const docSnap of progSnap.docs) {
          const r = docSnap.data();
          if (params.lesson_id && r.lessonId !== params.lesson_id) continue;
          const b = r.arm === "control" ? buckets.control : buckets.intervention;
          b.participants.add(String(r.anonId || r.userId || docSnap.id));
          b.records++;
          if (r.completed) b.completed++;
          b.earlySkips += Number(r.skippedEarlyCount) || 0;
          b.requeueCompleted += Number(r.requeueCompletedCount) || 0;
          b.hold2xCount += Number(r.hold2xCount) || 0;
          b.totalWatchSec += Number(r.totalWatchSec) || 0;
          b.quizAttempts += Number(r.microQuizAttempts) || 0;
          b.quizCorrect += Number(r.microQuizCorrect) || 0;
        }

        const fin = (b: ReturnType<typeof init>) => ({
          participants: b.participants.size,
          records: b.records,
          completionRatePct: b.records ? Math.round((b.completed / b.records) * 1000) / 10 : 0,
          earlySkips: b.earlySkips,
          requeueRecoveryPct: b.earlySkips ? Math.round((b.requeueCompleted / b.earlySkips) * 1000) / 10 : 0,
          hold2xCount: b.hold2xCount,
          totalWatchMin: Math.round((b.totalWatchSec / 60) * 10) / 10,
          quizAccuracyPct: b.quizAttempts ? Math.round((b.quizCorrect / b.quizAttempts) * 1000) / 10 : null,
        });

        const summary = {
          lessonFilter: params.lesson_id || null,
          totalEvents: evtSnap.size,
          intervention: fin(buckets.intervention),
          control: fin(buckets.control),
        };
        if (params.response_format === ResponseFormat.JSON) return jsonResult(summary);

        const { intervention: iv, control: ct } = summary;
        return textResult(
          [
            `# Thống kê NCKH Video Học (${summary.totalEvents} sự kiện bất biến)`,
            "",
            "| Chỉ số | Nhóm Can thiệp (Smart Feed) | Nhóm Chứng (Playlist) |",
            "| :--- | :---: | :---: |",
            `| Số SV tham gia (n) | ${iv.participants} | ${ct.participants} |`,
            `| Tỉ lệ hoàn thành ≥ 90% | ${iv.completionRatePct}% | ${ct.completionRatePct}% |`,
            `| Lượt lướt sớm < 90% | ${iv.earlySkips} | ${ct.earlySkips} |`,
            `| Tỉ lệ quay lại xem nốt | ${iv.requeueRecoveryPct}% | ${ct.requeueRecoveryPct}% |`,
            `| Số lần nhấn giữ 2× | ${iv.hold2xCount} | ${ct.hold2xCount} |`,
            `| Tổng phút xem thực | ${iv.totalWatchMin} | ${ct.totalWatchMin} |`,
            `| Chính xác Micro-Quiz | ${iv.quizAccuracyPct ?? "—"} | ${ct.quizAccuracyPct ?? "—"} |`,
          ].join("\n"),
        );
      } catch (error) {
        return handleError(error);
      }
    },
  );
}
