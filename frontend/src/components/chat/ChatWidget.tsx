"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useAuth, type AuthStatus } from "@/components/auth/auth-provider";
import { ApiError } from "@/lib/api/client";
import { getChatErrorMessage } from "@/lib/chat-error-message.mjs";
import { createChatSubmitLock } from "@/lib/chat-submit-lock.mjs";
import { ProductImage } from "@/components/products/product-image";
import { formatProductPrice } from "@/lib/format-product-price";
import {
  getChatHistory,
  sendChatMessage,
  type ChatMessage,
  type ChatRole,
} from "@/lib/api/chat";
import type { ProductResponse } from "@/types/product";

interface ChatBubble {
  id: number | string;
  role: ChatRole;
  content: string;
  created_at: string;
  products?: ProductResponse[];
}

interface ChatPanelProps {
  accessToken: string | null;
  onClose: () => void;
  signOut: () => void;
  status: AuthStatus;
  userId: number | null;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return getChatErrorMessage(error.status, error.detail);
  }
  return getChatErrorMessage(null, null);
}

function toChatBubbles(messages: ChatMessage[]): ChatBubble[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    created_at: message.created_at,
  }));
}

export function ChatWidget() {
  const { accessToken, signOut, status, user } = useAuth();
  const userId = status === "authenticated" ? user?.id ?? null : null;
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-[60] sm:bottom-4">
      {isOpen && (
        <ChatPanel
          accessToken={accessToken}
          key={userId === null ? status : `user-${userId}`}
          onClose={() => setIsOpen(false)}
          signOut={signOut}
          status={status}
          userId={userId}
        />
      )}
      <button
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close NexCart chat" : "Open NexCart chat"}
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-brand-contrast shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        {isOpen ? "Close chat" : "Chat with NexCart"}
      </button>
    </div>
  );
}

function ChatPanel({
  accessToken,
  onClose,
  signOut,
  status,
  userId,
}: ChatPanelProps) {
  const storageKey =
    userId === null ? null : `nexcart.chat.session.v1:${userId}`;
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [input, setInput] = useState("");
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const localMessageId = useRef(0);
  const requestLock = useRef(createChatSubmitLock());

  useEffect(() => {
    if (
      status !== "authenticated" ||
      !accessToken ||
      userId === null ||
      storageKey === null
    ) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    const activeAccessToken = accessToken;
    const activeStorageKey = storageKey;

    async function loadHistory() {
      setIsLoadingHistory(true);
      setError(null);
      let savedSessionId: string | null;

      try {
        savedSessionId = window.sessionStorage.getItem(activeStorageKey);
      } catch {
        if (active) {
          setError("Browser storage is unavailable; chat history cannot load.");
          setIsLoadingHistory(false);
        }
        return;
      }

      if (!savedSessionId) {
        if (active) {
          setSessionId(null);
          setMessages([]);
          setIsLoadingHistory(false);
        }
        return;
      }

      const activeSessionId = savedSessionId;
      setSessionId(activeSessionId);
      try {
        const history = await getChatHistory(
          activeAccessToken,
          activeSessionId,
          controller.signal,
        );
        if (active) {
          setMessages(toChatBubbles(history.messages));
        }
      } catch (historyError) {
        if (!active || controller.signal.aborted) {
          return;
        }
        if (
          historyError instanceof ApiError &&
          historyError.status === 401
        ) {
          signOut();
          setError("Your sign-in expired. Sign in again to continue chatting.");
        } else if (
          historyError instanceof ApiError &&
          [403, 404].includes(historyError.status)
        ) {
          try {
            window.sessionStorage.removeItem(activeStorageKey);
          } catch {
            setError("The unavailable chat could not be cleared from storage.");
            return;
          }
          setSessionId(null);
          setMessages([]);
          setError("That conversation is unavailable. Start a new chat.");
        } else {
          setError(getErrorMessage(historyError));
        }
      } finally {
        if (active) {
          setIsLoadingHistory(false);
        }
      }
    }

    void loadHistory();
    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, signOut, status, storageKey, userId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [isLoadingHistory, isSending, messages]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = input.trim();
    if (
      !message ||
      !accessToken ||
      !storageKey ||
      isLoadingHistory ||
      isSending ||
      !requestLock.current.acquire()
    ) {
      return;
    }

    setError(null);
    setIsSending(true);
    const createdAt = new Date().toISOString();
    const optimisticMessageId = `local-${localMessageId.current++}`;
    setMessages((current) => [
      ...current,
      {
        id: optimisticMessageId,
        role: "user",
        content: message,
        created_at: createdAt,
      },
    ]);

    try {
      const request = sessionId
        ? { message, session_id: sessionId }
        : { message };
      const response = await sendChatMessage(accessToken, request);
      setSessionId(response.session_id);
      setInput("");
      setMessages((current) => [
        ...current,
        {
          id: `local-${localMessageId.current++}`,
          role: "assistant",
          content: response.reply,
          created_at: new Date().toISOString(),
          products: response.products ?? [],
        },
      ]);
      try {
        window.sessionStorage.setItem(storageKey, response.session_id);
      } catch {
        setError("Your reply arrived, but this tab could not save the chat ID.");
      }
    } catch (sendError) {
      setMessages((current) =>
        current.filter((message) => message.id !== optimisticMessageId),
      );
      if (sendError instanceof ApiError && sendError.status === 401) {
        signOut();
        setError("Your sign-in expired. Sign in again to continue chatting.");
      } else if (
        sendError instanceof ApiError &&
        [403, 404].includes(sendError.status)
      ) {
        setSessionId(null);
        setMessages([]);
        try {
          window.sessionStorage.removeItem(storageKey);
        } catch {
          setError("This conversation could not be cleared from storage.");
          return;
        }
        setError("That conversation is unavailable. Start a new chat.");
      } else {
        setError(getErrorMessage(sendError));
      }
    } finally {
      requestLock.current.release();
      setIsSending(false);
    }
  }

  function startNewChat() {
    setSessionId(null);
    setMessages([]);
    setError(null);
    if (!storageKey) {
      return;
    }
    try {
      window.sessionStorage.removeItem(storageKey);
    } catch {
      setError("Browser storage could not clear the saved conversation.");
    }
  }

  return (
    <section
      aria-label="NexCart customer support chat"
      className="absolute bottom-16 right-0 flex h-[min(34rem,65dvh)] max-h-[calc(100dvh-11rem)] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border bg-soft px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            NexCart Assistant
          </h2>
          <p className="text-xs text-muted">
            Shopping help and account-specific answers
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {status === "authenticated" && (
            <button
              aria-label="Start a new chat"
              className="min-h-11 rounded-lg px-2 text-xs font-semibold text-brand transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
              disabled={isLoadingHistory || isSending}
              onClick={startNewChat}
              type="button"
            >
              New chat
            </button>
          )}
          <button
            aria-label="Close chat"
            className="flex size-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-white hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            onClick={onClose}
            type="button"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </header>

      <div
        aria-live="polite"
        className="flex-1 space-y-3 overflow-y-auto p-4"
      >
        {status === "loading" && (
          <p className="text-sm text-muted">Checking your sign-in…</p>
        )}
        {status === "error" && (
          <p className="text-sm text-muted">
            We could not verify your sign-in.
          </p>
        )}
        {status === "unauthenticated" && (
          <div className="rounded-xl bg-soft p-4">
            <p className="text-sm text-foreground">
              Sign in to start a private support conversation.
            </p>
            <Link
              className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-brand-contrast transition-colors hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              href="/login"
            >
              Sign in
            </Link>
          </div>
        )}
        {status === "authenticated" && isLoadingHistory && (
          <p className="text-sm text-muted" role="status">
            Loading your conversation…
          </p>
        )}
        {status === "authenticated" &&
          !isLoadingHistory &&
          messages.length === 0 && (
            <div className="rounded-xl bg-soft p-4">
              <p className="text-sm font-medium text-foreground">
                How can we help?
              </p>
              <p className="mt-1 text-sm text-muted">
                Ask about products, your orders, cart, or wishlist.
              </p>
            </div>
          )}
        {messages.map((message) => (
          <div
            className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            key={message.id}
          >
            <div
              className={`flex w-full flex-col gap-2 ${
                message.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <p
                className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                  message.role === "user"
                    ? "rounded-br-md bg-brand text-brand-contrast"
                    : "rounded-bl-md bg-soft text-foreground"
                }`}
              >
                {message.content}
              </p>
              {message.products?.length ? (
                <div className="grid w-full max-w-[85%] gap-2">
                  {message.products.map((product) => (
                    <Link
                      aria-label={`View ${product.name} details`}
                      className="flex min-w-0 items-center gap-3 rounded-xl border border-border bg-surface p-2 transition-colors hover:border-brand/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                      href={`/products/${product.id}`}
                      key={product.id}
                    >
                      <ProductImage
                        alt={product.name}
                        className="size-16 shrink-0 rounded-lg"
                        fit="contain"
                        imageUrl={product.image_url}
                        loading="lazy"
                        sizes="64px"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-medium text-foreground">
                          {product.name}
                        </span>
                        <span className="mt-1 block text-sm font-semibold text-foreground">
                          {formatProductPrice(product.price)}
                        </span>
                        <span className="mt-1 block text-xs text-muted">
                          {product.stock > 0
                            ? `${product.stock} in stock`
                            : "Out of stock"}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ))}
        {isSending && (
          <p className="text-sm text-muted" role="status">
            NexCart Assistant is responding…
          </p>
        )}
        <div ref={messagesEndRef} />
      </div>

      {error && (
        <p
          className="border-t border-border bg-danger-soft px-4 py-2 text-sm text-danger"
          role="alert"
        >
          {error}
        </p>
      )}

      {status === "authenticated" && (
        <form
          className="flex items-end gap-2 border-t border-border p-3"
          onSubmit={handleSubmit}
        >
          <label className="sr-only" htmlFor="nexcart-chat-message">
            Your message
          </label>
          <textarea
            className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
            disabled={isLoadingHistory || isSending || !accessToken}
            id="nexcart-chat-message"
            maxLength={4000}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Type a message…"
            rows={1}
            value={input}
          />
          <button
            aria-label="Send message"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast transition-colors hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!input.trim() || isLoadingHistory || isSending}
            type="submit"
          >
            Send
          </button>
        </form>
      )}
    </section>
  );
}
