/**
 * Hằng số dùng chung cho Zitthenkne MCP server.
 */

// Project ID Firebase của app Zitthenkne (lấy từ core/firebase-init.js của web app)
export const DEFAULT_PROJECT_ID = "zitthenkne";

// Giới hạn ký tự của một phản hồi tool để tránh tràn context của agent.
export const CHARACTER_LIMIT = 25000;

// Tên các collection trong Firestore.
export const COLLECTIONS = {
  QUIZ_SETS: "quiz_sets",
  QUIZ_FOLDERS: "quiz_folders",
  QUIZ_RESULTS: "quiz_results",
  STUDY_ROOMS: "study_rooms",
  MEDICAL_RECORDS: "medical_records",
  STUDY_VIDEOS: "study_videos",
  STUDY_VIDEO_PROGRESS: "study_video_progress",
  STUDY_VIDEO_EVENTS: "study_video_events",
  USERS: "users",
} as const;

export const DEFAULT_VIDEO_OWNER_UID = "qZ5dzmJzrjdpN9l4n9x5UGPwHE43";
export const DEFAULT_VIDEO_REPO = "zitthenkne/webhoctap2";
export const DEFAULT_VIDEO_RELEASE_TAG = "study-videos-v1";
export const WEB_APP_URL = "https://zitthenkne.vercel.app";

// Định dạng phản hồi.
export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json",
}
