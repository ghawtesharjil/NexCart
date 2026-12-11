import assert from "node:assert/strict";
import test from "node:test";

import { createChatSubmitLock } from "../src/lib/chat-submit-lock.mjs";

test("chat submission lock rejects duplicate in-flight submissions", () => {
  const lock = createChatSubmitLock();

  assert.equal(lock.acquire(), true);
  assert.equal(lock.acquire(), false);

  lock.release();

  assert.equal(lock.acquire(), true);
});

test("chat submission can be retried after a failed request releases its lock", async () => {
  const lock = createChatSubmitLock();

  assert.equal(lock.acquire(), true);
  await assert.rejects(
    (async () => {
      try {
        await Promise.reject(new Error("request failed"));
      } finally {
        lock.release();
      }
    })(),
    /request failed/,
  );

  assert.equal(lock.acquire(), true);
});

