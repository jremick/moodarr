import { parentPort, workerData } from "node:worker_threads";
import type { SearchRequest } from "../../shared/types";
import { UserRepository } from "../auth/userRepository";
import type { AppConfig } from "../config";
import { createDatabase } from "../db/database";
import { MediaRepository } from "../db/mediaRepository";
import { SeerrClient } from "../integrations/seerrClient";
import { safeErrorMessage } from "../security/redact";
import { createConfiguredSearchService } from "./searchService";

interface WorkerData {
  config: AppConfig;
  role: "search" | "diagnostics";
}

interface SearchMessage {
  type: "search";
  id: number;
  request: SearchRequest;
  authUserId?: string;
  exposeBriefDiagnostics?: boolean;
  deadlineMs: number;
}

interface RecommendationDiagnosticsMessage {
  type: "recommendationDiagnostics";
  id: number;
}

const { config, role } = workerData as WorkerData;
const db = createDatabase(config.dbPath);
// The parent completes startup repairs before spawning workers; repeating them here can contend on the shared database.
const repository = new MediaRepository(db, { runStartupRepairs: false });
const service = role === "search" ? createConfiguredSearchService(config, repository, new SeerrClient(config), new UserRepository(db)) : undefined;

function postFailure(id: number, error: unknown) {
  const statusCode = typeof error === "object" && error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
  parentPort?.postMessage({ type: "error", id, statusCode, error: safeErrorMessage(error, config.knownSecrets) });
}

parentPort?.on("message", async (message: SearchMessage | RecommendationDiagnosticsMessage) => {
  if (message.type === "recommendationDiagnostics") {
    if (role !== "diagnostics") return;
    try {
      parentPort?.postMessage({ type: "recommendationDiagnosticsResult", id: message.id, result: repository.recommendationDiagnostics() });
    } catch (error) {
      postFailure(message.id, error);
    }
    return;
  }
  if (role !== "search" || !service) return;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(Object.assign(new DOMException("Search deadline exceeded.", "TimeoutError"), { statusCode: 504 }));
  }, message.deadlineMs);
  try {
    const result = await service.search(message.request, { authUserId: message.authUserId, exposeBriefDiagnostics: message.exposeBriefDiagnostics, signal: controller.signal });
    parentPort?.postMessage({ type: "searchResult", id: message.id, result });
  } catch (error) {
    postFailure(message.id, error);
  } finally {
    clearTimeout(timer);
  }
});

parentPort?.postMessage({ type: "ready", role });
