import { apiClient } from "@/lib/api/client";
import { CHAT_ENDPOINTS } from "@/lib/api/endpoints";

export type ChatRole = "user" | "assistant";

export interface ChatHistoryEntry {
  role: ChatRole;
  content: string;
}

export interface ChatRequest {
  message: string;
  history: ChatHistoryEntry[];
}

export interface ChatResponse {
  reply: string;
  sources_used: number;
}

export async function sendGroundedChatMessage(
  accessToken: string | null,
  request: ChatRequest,
): Promise<ChatResponse> {
  const response = await apiClient.post<ChatResponse>(
    CHAT_ENDPOINTS.send,
    request,
    accessToken ? { accessToken } : undefined,
  );
  if (
    !response ||
    typeof response.reply !== "string" ||
    !response.reply.trim() ||
    !Number.isInteger(response.sources_used) ||
    response.sources_used < 0 ||
    response.sources_used > 5
  ) {
    throw new Error("The chat service returned an invalid response.");
  }
  return response;
}
