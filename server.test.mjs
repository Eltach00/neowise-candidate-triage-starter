import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { Readable } from "node:stream";
import test from "node:test";
import { handleRequest } from "./server.mjs";

async function postTriage(body) {
  const request = Object.assign(Readable.from([Buffer.from(body)]), {
    method: "POST",
    url: "/api/triage",
  });
  let status;
  let output;
  await handleRequest(request, {
    writeHead(code) {
      status = code;
    },
    end(data) {
      output = data;
    },
  });
  return { status, body: JSON.parse(output) };
}

const manualReview = {
  status: 200,
  body: { status: "manual_review", topic: null, draft: null },
};

test("returns the topic and draft for a valid application", async () => {
  for (const [text, topic] of [
    ["Когда будет доставка?", "delivery"],
    ["Какова стоимость заказа?", "pricing"],
    ["Как с вами связаться?", "other"],
  ]) {
    assert.deepEqual(await postTriage(JSON.stringify({ text })), {
      status: 200,
      body: {
        status: "ready",
        topic,
        draft: "Спасибо за обращение. Уточним детали заявки.",
      },
    });
  }
});

test("rejects invalid input with HTTP 400", async () => {
  for (const body of [
    "",
    "{",
    "null",
    "{}",
    '{"text":null}',
    '{"text":42}',
    '{"text":""}',
    '{"text":"  "}',
  ]) {
    assert.deepEqual(
      await postTriage(body),
      { status: 400, body: { status: "invalid_input" } },
      `request body: ${JSON.stringify(body)}`,
    );
  }
});

for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`falls back to manual review for ${marker}`, async () => {
    assert.deepEqual(await postTriage(JSON.stringify({ text: marker })), manualReview);
  });
}

test("falls back to manual review before the slow model can reply", async () => {
  const startedAt = performance.now();
  const reply = await postTriage('{"text":"[timeout]"}');
  const elapsed = performance.now() - startedAt;
  assert.deepEqual(reply, manualReview);
  // Allow CI scheduling delays while still distinguishing the 300 ms deadline
  // from the mock's normal 1200 ms wait in this scenario.
  assert.ok(elapsed < 650, `request took ${Math.round(elapsed)} ms`);
});
