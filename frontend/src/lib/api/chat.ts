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

export interface ChatCitation {
  source_id: string;
  title: string;
  doc_type: "product" | "policy" | "account";
  product_id: number | null;
  score: number;
  retrieval_channels: string[];
}

export interface ChatRequest {
  message: string;
  session_id?: string;
}

export interface ChatResponse {
  reply: string;
  session_id: string;
  products?: ProductResponse[];
  citations?: ChatCitation[];
  retrieval_mode?: string;
}

export interface ChatHistoryResponse {
  session_id: string;
  messages: ChatMessage[];
}

function isValidCitation(value: unknown): value is ChatCitation {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const citation = value as Record<string, unknown>;
  return (
    typeof citation.source_id === "string" &&
    typeof citation.title === "string" &&
    (citation.doc_type === "product" ||
      citation.doc_type === "policy" ||
      citation.doc_type === "account") &&
    (citation.product_id === null ||
      typeof citation.product_id === "number") &&
    typeof citation.score === "number" &&
    Array.isArray(citation.retrieval_channels)
  );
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
    (response.products !== undefined && !Array.isArray(response.products)) ||
    (response.citations !== undefined &&
      (!Array.isArray(response.citations) ||
        !response.citations.every(isValidCitation)))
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
