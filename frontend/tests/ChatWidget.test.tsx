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
  sendChatMessage,
  type ChatResponse,
} from "../src/lib/api/chat";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/products",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    sessionActive: true,
    signOut: vi.fn(),
    status: "authenticated",
    user: { id: 7, role: "customer" },
  }),
}));
vi.mock("@/lib/api/chat", () => ({
  sendChatMessage: vi.fn(),
}));

const STARTER_PROMPTS = [
  "Browse available products",
  "How do I track or cancel an order?",
  "Shipping & return policy",
];

function openChat() {
  fireEvent.click(screen.getByRole("button", { name: "Chat with us" }));
}

describe("ChatWidget", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: vi.fn(),
    });
    vi.mocked(sendChatMessage).mockReset();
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

  it("sends a starter prompt, tracks session_id, and refocuses the input", async () => {
    let resolveResponse!: (response: ChatResponse) => void;
    vi.mocked(sendChatMessage).mockReturnValueOnce(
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
    expect(sendChatMessage).toHaveBeenCalledWith(true, { message: prompt });

    resolveResponse({
      reply: "Here are some products [S1].",
      session_id: "11111111-1111-4111-8111-111111111111",
      citations: [],
      products: [],
      retrieval_mode: "hybrid",
    });
    await screen.findByText("Here are some products [S1].");
    const input = screen.getByRole("textbox", { name: "Your message" });
    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });

    vi.mocked(sendChatMessage).mockResolvedValueOnce({
      reply: "Follow-up answer.",
      session_id: "11111111-1111-4111-8111-111111111111",
      citations: [],
      products: [],
      retrieval_mode: "hybrid",
    });
    fireEvent.change(input, { target: { value: "Tell me more" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByText("Follow-up answer.");
    expect(sendChatMessage).toHaveBeenLastCalledWith(true, {
      message: "Tell me more",
      session_id: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("renders grounded citations and linked product cards", async () => {
    vi.mocked(sendChatMessage).mockResolvedValueOnce({
      reply: "Try Logitech M331 [S1].",
      session_id: "22222222-2222-4222-8222-222222222222",
      citations: [
        {
          source_id: "S1",
          title: "Logitech M331",
          doc_type: "product",
          product_id: 14,
          score: 0.87,
          retrieval_channels: ["vector", "keyword"],
        },
      ],
      products: [
        {
          id: 14,
          name: "Logitech M331",
          description: "Quiet wireless mouse",
          price: "1299.00",
          stock: 5,
          category: "Computer Accessories",
          vendor_id: 2,
          image_url: null,
        },
      ],
      retrieval_mode: "hybrid",
    });

    render(<ChatWidget />);
    openChat();

    const input = screen.getByRole("textbox", { name: "Your message" });
    fireEvent.change(input, { target: { value: "quiet wireless mouse" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await screen.findByText("Try Logitech M331 [S1].");
    expect(screen.getByText("[S1] Logitech M331")).toBeTruthy();
    const productLink = screen.getByRole("link", { name: /Logitech M331/i });
    expect(productLink.getAttribute("href")).toBe("/products/14");
  });

  it("resets session_id when starting a new chat", async () => {
    vi.mocked(sendChatMessage).mockResolvedValue({
      reply: "First answer",
      session_id: "33333333-3333-4333-8333-333333333333",
      citations: [],
      products: [],
      retrieval_mode: "hybrid",
    });

    render(<ChatWidget />);
    openChat();
    const input = screen.getByRole("textbox", { name: "Your message" });
    fireEvent.change(input, { target: { value: "Hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await screen.findByText("First answer");

    fireEvent.click(screen.getByRole("button", { name: "Start a new chat" }));
    const freshInput = screen.getByRole("textbox", { name: "Your message" });
    fireEvent.change(freshInput, { target: { value: "Shipping policy" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() => {
      expect(sendChatMessage).toHaveBeenLastCalledWith(true, {
        message: "Shipping policy",
      });
    });
  });
});
