import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChatWidget } from "../src/components/chat/ChatWidget";
import {
  sendGroundedChatMessage,
  type ChatResponse,
} from "../src/lib/api/chatApi";

vi.mock("next/link", () => ({ default: "a" }));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    accessToken: "test-access-token",
    signOut: vi.fn(),
    status: "authenticated",
    user: { id: 7, role: "customer" },
  }),
}));
vi.mock("@/lib/api/chatApi", () => ({
  sendGroundedChatMessage: vi.fn(),
}));

const STARTER_PROMPTS = [
  "Browse available products",
  "How do I track or cancel an order?",
  "Shipping & return policy",
];

function openChat() {
  fireEvent.click(screen.getByRole("button", { name: "Chat with us" }));
}

async function submitMessageWithSources(sourcesUsed: number) {
  vi.mocked(sendGroundedChatMessage).mockResolvedValueOnce({
    reply: "Assistant response",
    sources_used: sourcesUsed,
  });
  render(<ChatWidget />);
  openChat();

  const input = screen.getByRole("textbox", { name: "Your message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await screen.findByText("Assistant response");
  await waitFor(() => {
    expect(document.activeElement).toBe(input);
  });
}

describe("ChatWidget", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    vi.mocked(sendGroundedChatMessage).mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows starter prompts in an empty authenticated chat", () => {
    render(<ChatWidget />);
    openChat();

    for (const prompt of STARTER_PROMPTS) {
      expect(
        screen.getByRole("button", { name: prompt }),
      ).toBeTruthy();
    }
  });

  it("sends a starter prompt, hides the chips, and refocuses the input", async () => {
    let resolveResponse!: (response: ChatResponse) => void;
    vi.mocked(sendGroundedChatMessage).mockReturnValueOnce(
      new Promise<ChatResponse>((resolve) => {
        resolveResponse = resolve;
      }),
    );
    render(<ChatWidget />);
    openChat();

    const prompt = STARTER_PROMPTS[0];
    fireEvent.click(screen.getByRole("button", { name: prompt }));

    expect(screen.getByText(prompt)).toBeTruthy();
    expect(screen.getByText("Thinking...")).toBeTruthy();
    expect(screen.queryByRole("button", { name: prompt })).toBeNull();
    expect(sendGroundedChatMessage).toHaveBeenCalledWith(
      "test-access-token",
      { message: prompt, history: [] },
    );

    resolveResponse({ reply: "Here are some products.", sources_used: 1 });
    await screen.findByText("Here are some products.");
    const input = screen.getByRole("textbox", { name: "Your message" });
    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });
  });

  it("hides the source badge for zero-source assistant replies", async () => {
    await submitMessageWithSources(0);

    expect(screen.queryByText(/sources? used/i)).toBeNull();
  });

  it("shows the source badge for grounded assistant replies", async () => {
    await submitMessageWithSources(2);

    expect(screen.getByText("2 sources used")).toBeTruthy();
  });
});
