import { apiClient } from "@/lib/api/client";
import { CHAT_ENDPOINTS } from "@/lib/api/endpoints";
import type { ProductResponse } from "@/types/product";

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  id: number;
  role: ChatRole;
  content: string;
  created_at: string;
}

export interface ChatRequest {
  message: string;
  session_id?: string;
}

export interface ChatResponse {
  reply: string;
  session_id: string;
  products?: ProductResponse[];
}

export interface ChatHistoryResponse {
  session_id: string;
  messages: ChatMessage[];
}

export async function sendChatMessage(
  sessionActive: boolean,
  request: ChatRequest,
): Promise<ChatResponse> {
  const response = await apiClient.post<ChatResponse>(
    CHAT_ENDPOINTS.send,
    request,
    { sessionActive },
  );
  if (
    !response ||
    typeof response.reply !== "string" ||
    !response.reply.trim() ||
    typeof response.session_id !== "string" ||
    (response.products !== undefined && !Array.isArray(response.products))
  ) {
    throw new Error("The chat service returned an invalid response.");
  }
  return response;
}

export async function getChatHistory(
  sessionActive: boolean,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ChatHistoryResponse> {
  const response = await apiClient.get<ChatHistoryResponse>(
    CHAT_ENDPOINTS.history(sessionId),
    { sessionActive, signal },
  );
  if (!response) {
    throw new Error("The chat service returned an empty history response.");
  }
  return response;
}
