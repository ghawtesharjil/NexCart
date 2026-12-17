"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { useAuth, type AuthStatus } from "@/components/auth/auth-provider";
import { ApiError } from "@/lib/api/client";
import {
  sendChatMessage,
  type ChatCitation,
  type ChatRole,
} from "@/lib/api/chat";
import { getChatErrorMessage } from "@/lib/chat-error-message.mjs";
import { createChatSubmitLock } from "@/lib/chat-submit-lock.mjs";
import { formatProductPrice } from "@/lib/format-product-price";
import { getLoginPath } from "@/lib/auth/redirects";
import type { ProductResponse } from "@/types/product";

interface ChatBubble {
  id: string;
  role: ChatRole;
  content: string;
  citations?: ChatCitation[];
  products?: ProductResponse[];
}

const STARTER_PROMPTS = [
  "Browse available products",
  "How do I track or cancel an order?",
  "Shipping & return policy",
] as const;

interface ChatPanelProps {
  loginHref: string;
  sessionActive: boolean;
  isOpen: boolean;
  onClose: () => void;
  signOut: () => void;
  status: AuthStatus;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return getChatErrorMessage(error.status, error.detail);
  }
  return getChatErrorMessage(null, null);
}

export function ChatWidget() {
  const { sessionActive, signOut, status, user } = useAuth();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams?.toString();
  const returnTo = pathname
    ? `${pathname}${query ? `?${query}` : ""}`
    : null;
  const userId = status === "authenticated" ? user?.id ?? null : null;
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-[60] sm:bottom-4">
      <ChatPanel
        loginHref={getLoginPath(returnTo)}
        sessionActive={sessionActive}
        isOpen={isOpen}
        key={userId === null ? status : `user-${userId}`}
        onClose={() => setIsOpen(false)}
        signOut={signOut}
        status={status}
      />
      <button
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close Sarvify chat" : "Chat with us"}
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-brand-contrast shadow-lg transition-all duration-200 hover:-translate-y-0.5 hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
      >
        {isOpen ? "Close chat" : "Chat with us"}
      </button>
    </div>
  );
}

function ChatPanel({
  loginHref,
  sessionActive,
  isOpen,
  onClose,
  signOut,
  status,
}: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const localMessageId = useRef(0);
  const requestLock = useRef(createChatSubmitLock());
  const shouldRefocusInput = useRef(false);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [isSending, messages]);

  useEffect(() => {
    if (!isSending && shouldRefocusInput.current) {
      inputRef.current?.focus();
      shouldRefocusInput.current = false;
    }
  }, [isSending]);

  async function sendMessage(rawMessage: string) {
    const message = rawMessage.trim();
    if (
      !message ||
      !sessionActive ||
      isSending ||
      !requestLock.current.acquire()
    ) {
      return;
    }

    setError(null);
    setIsSending(true);
    shouldRefocusInput.current = true;
    const optimisticMessageId = `local-${localMessageId.current++}`;
    setMessages((current) => [
      ...current,
      {
        id: optimisticMessageId,
        role: "user",
        content: message,
      },
    ]);

    try {
      const response = await sendChatMessage(sessionActive, {
        message,
        ...(sessionId ? { session_id: sessionId } : {}),
      });
      setSessionId(response.session_id);
      setInput("");
      setMessages((current) => [
        ...current,
        {
          id: `local-${localMessageId.current++}`,
          role: "assistant",
          content: response.reply,
          citations: response.citations,
          products: response.products,
        },
      ]);
    } catch (sendError) {
      setMessages((current) =>
        current.filter((entry) => entry.id !== optimisticMessageId),
      );
      if (sendError instanceof ApiError && sendError.status === 401) {
        signOut();
        setError("Your sign-in expired. Sign in again to continue chatting.");
      } else {
        setError(getErrorMessage(sendError));
      }
    } finally {
      requestLock.current.release();
      setIsSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  function startNewChat() {
    setMessages([]);
    setSessionId(null);
    setInput("");
    setError(null);
  }

  return (
    <section
      aria-hidden={!isOpen}
      aria-label="Sarvify customer support chat"
      className={`absolute bottom-16 right-0 flex h-[min(34rem,65dvh)] max-h-[calc(100dvh-11rem)] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl transition-opacity duration-200 ${
        isOpen
          ? "visible opacity-100"
          : "pointer-events-none invisible opacity-0"
      }`}
      inert={!isOpen}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border bg-soft px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Sarvify Assistant
          </h2>
          <p className="text-xs text-muted">
            Hybrid catalog &amp; policy RAG assistant
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {status === "authenticated" && (
            <button
              aria-label="Start a new chat"
              className="min-h-11 rounded-lg px-2 text-xs font-semibold text-brand transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
              disabled={isSending}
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
              href={loginHref}
            >
              Sign in
            </Link>
          </div>
        )}
        {status === "authenticated" && messages.length === 0 && (
          <div className="rounded-xl bg-soft p-4">
            <p className="text-sm font-medium text-foreground">
              How can we help?
            </p>
            <p className="mt-1 text-sm text-muted">
              Ask about products, availability, orders, shipping, returns, or
              payments.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  className="min-h-9 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50"
                  disabled={isSending}
                  key={prompt}
                  onClick={() => void sendMessage(prompt)}
                  type="button"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message) => (
          <div
            className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            key={message.id}
          >
            <div
              className={`flex max-w-[90%] flex-col gap-1.5 ${
                message.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <p
                className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${
                  message.role === "user"
                    ? "rounded-br-md bg-brand text-brand-contrast"
                    : "rounded-bl-md bg-soft text-foreground"
                }`}
              >
                {message.content}
              </p>
              {message.products && message.products.length > 0 && (
                <ul className="w-full space-y-1.5">
                  {message.products.map((product) => (
                    <li key={product.id}>
                      <Link
                        className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs transition-colors hover:border-brand hover:bg-white"
                        href={`/products/${product.id}`}
                        onClick={onClose}
                      >
                        <span className="truncate font-semibold text-foreground">
                          {product.name}
                        </span>
                        <span className="shrink-0 font-medium text-brand">
                          {formatProductPrice(Number(product.price))}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {message.citations && message.citations.length > 0 && (
                <div className="flex flex-wrap gap-1 px-1">
                  {message.citations.map((citation) => (
                    <span
                      className="rounded-md bg-soft px-1.5 py-0.5 text-[11px] text-muted"
                      key={citation.source_id}
                      title={`${citation.title} (${citation.retrieval_channels.join(" + ")})`}
                    >
                      [{citation.source_id}] {citation.title}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {isSending && (
          <p className="text-sm text-muted" role="status">
            Thinking...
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
          <label className="sr-only" htmlFor="sarvify-chat-message">
            Your message
          </label>
          <textarea
            className="max-h-32 min-h-11 flex-1 resize-y rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
            disabled={isSending || !sessionActive}
            id="sarvify-chat-message"
            maxLength={4000}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Type a message…"
            ref={inputRef}
            rows={1}
            value={input}
          />
          <button
            aria-label="Send message"
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-contrast transition-colors hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!input.trim() || isSending || !sessionActive}
            type="submit"
          >
            Send
          </button>
        </form>
      )}
    </section>
  );
}
