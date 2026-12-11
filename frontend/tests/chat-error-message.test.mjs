import assert from "node:assert/strict";
import test from "node:test";

import { getChatErrorMessage } from "../src/lib/chat-error-message.mjs";

test("shows safe validation details and useful provider failure messages", () => {
  assert.equal(
    getChatErrorMessage(400, "Remove credentials before sending."),
    "Remove credentials before sending.",
  );
  assert.equal(
    getChatErrorMessage(429, "Chat request limit reached."),
    "The chat is busy. Please wait a moment and try again.",
  );
  assert.equal(
    getChatErrorMessage(503, "internal exception detail"),
    "The assistant is temporarily unavailable. Please try again later.",
  );
  assert.equal(
    getChatErrorMessage(null, null),
    "The chat service is unavailable. Please try again.",
  );
});
