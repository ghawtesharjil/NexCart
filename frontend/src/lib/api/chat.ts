import { apiClient } from "@/lib/api/client";
import { CHAT_ENDPOINTS } from "@/lib/api/endpoints";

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
}

export interface ChatHistoryResponse {
  session_id: string;
  messages: ChatMessage[];
}

export async function sendChatMessage(
  accessToken: string,
  request: ChatRequest,
): Promise<ChatResponse> {
  const response = await apiClient.post<ChatResponse>(
    CHAT_ENDPOINTS.send,
    request,
    { accessToken },
  );
  if (!response) {
    throw new Error("The chat service returned an empty response.");
  }
  return response;
}

export async function getChatHistory(
  accessToken: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<ChatHistoryResponse> {
  const response = await apiClient.get<ChatHistoryResponse>(
    CHAT_ENDPOINTS.history(sessionId),
    { accessToken, signal },
  );
  if (!response) {
    throw new Error("The chat service returned an empty history response.");
  }
  return response;
}
