"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const { test } = require("node:test");
const WebSocket = require("ws");
const { createChatServer } = require("../server");

async function startServer() {
  const server = createChatServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  return {
    server,
    httpUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}`,
  };
}

function trackMessages(socket) {
  const received = [];
  const waiters = [];

  socket.on("message", (rawMessage) => {
    const data = JSON.parse(rawMessage.toString());
    received.push(data);
    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index].predicate(data)) {
        waiters[index].resolve(data);
        waiters.splice(index, 1);
      }
    }
  });

  return {
    socket,
    waitFor(predicate) {
      const existing = received.find(predicate);
      if (existing) {
        return Promise.resolve(existing);
      }
      return new Promise((resolve) => waiters.push({ predicate, resolve }));
    },
  };
}

async function connectClient(wsUrl, httpUrl) {
  const socket = new WebSocket(wsUrl, {
    headers: { Origin: httpUrl },
  });
  const tracked = trackMessages(socket);
  await once(socket, "open");
  return tracked;
}

async function stopServer(server, clients = []) {
  for (const { socket } of clients) {
    if (socket.readyState === WebSocket.OPEN) {
      socket.close();
    }
  }
  await Promise.all(
    clients.map(({ socket }) =>
      socket.readyState === WebSocket.CLOSED
        ? Promise.resolve()
        : once(socket, "close"),
    ),
  );
  await new Promise((resolve) => server.close(resolve));
}

test("serves the chat interface and its static assets", async () => {
  const { server, httpUrl } = await startServer();
  try {
    const page = await fetch(httpUrl);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Room chat/);

    const script = await fetch(`${httpUrl}/app.js`);
    assert.equal(script.status, 200);
    assert.equal(script.headers.get("x-content-type-options"), "nosniff");

    const missing = await fetch(`${httpUrl}/unknown`);
    assert.equal(missing.status, 404);
  } finally {
    await stopServer(server);
  }
});

test("broadcasts messages to everyone and keeps malformed input from crashing", async () => {
  const { server, httpUrl, wsUrl } = await startServer();
  const clients = [];
  try {
    const first = await connectClient(wsUrl, httpUrl);
    clients.push(first);
    const firstInit = await first.waitFor((data) => data.type === "init");
    assert.equal(firstInit.id, "Guest 1");

    const second = await connectClient(wsUrl, httpUrl);
    clients.push(second);
    const secondInit = await second.waitFor((data) => data.type === "init");
    assert.equal(secondInit.id, "Guest 2");
    await first.waitFor(
      (data) => data.type === "update" && data.players.length === 2,
    );

    first.socket.send("not JSON");
    const malformed = await first.waitFor((data) => data.type === "error");
    assert.match(malformed.message, /could not be read/i);

    first.socket.send(
      JSON.stringify({ type: "chat", message: "x".repeat(501) }),
    );
    const oversized = await first.waitFor(
      (data) => data.type === "error" && data.message.includes("500"),
    );
    assert.match(oversized.message, /500 characters or fewer/i);

    const firstChat = first.waitFor((data) => data.type === "chat");
    const secondChat = second.waitFor((data) => data.type === "chat");
    first.socket.send(JSON.stringify({
      type: "chat",
      message: "  Hello everyone!  ",
      clientMessageId: "test-message-1",
    }));
    const [receivedByFirst, receivedBySecond] = await Promise.all([
      firstChat,
      secondChat,
    ]);

    assert.equal(receivedByFirst.from, firstInit.id);
    assert.equal(receivedByFirst.message, "Hello everyone!");
    assert.equal(receivedByFirst.clientMessageId, "test-message-1");
    assert.equal(receivedBySecond.sentAt, receivedByFirst.sentAt);
  } finally {
    await stopServer(server, clients);
  }
});

test("rejects cross-origin browser websocket connections", async () => {
  const { server, httpUrl, wsUrl } = await startServer();
  const socket = new WebSocket(wsUrl, {
    headers: { Origin: "http://different.example" },
  });
  try {
    const [error] = await once(socket, "error");
    assert.match(error.message, /unexpected server response: 403/i);
  } finally {
    socket.terminate();
    await stopServer(server);
  }
});
