"use strict";

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const WebSocket = require("ws");

const ROOT = __dirname;
const MAX_MESSAGE_LENGTH = 500;
const ASSETS = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.css", ["app.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
]);

function createChatServer() {
  const players = new Map();
  let nextPlayerNumber = 1;

  const app = http.createServer((request, response) => {
    if (request.method !== "GET") {
      response.writeHead(405, { Allow: "GET" });
      response.end("Method not allowed");
      return;
    }

    let pathname;
    try {
      pathname = new URL(request.url, "http://localhost").pathname;
    } catch {
      response.writeHead(400);
      response.end("Invalid request");
      return;
    }

    const asset = ASSETS.get(pathname);
    if (!asset) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    fs.readFile(path.join(ROOT, asset[0]), (error, content) => {
      if (error) {
        console.error(`Could not read ${asset[0]}:`, error);
        response.writeHead(500);
        response.end("The chat page could not be loaded.");
        return;
      }

      response.writeHead(200, {
        "Content-Type": asset[1],
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'self'; connect-src 'self' ws: wss:; style-src 'self'; " +
          "script-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(content);
    });
  });

  const webSocketServer = new WebSocket.Server({
    server: app,
    maxPayload: 4096,
    verifyClient: ({ origin, req }, done) => {
      let sameOrigin = false;
      try {
        sameOrigin = new URL(origin).host === req.headers.host;
      } catch {
        sameOrigin = false;
      }
      done(sameOrigin, sameOrigin ? undefined : 403, "Origin not allowed");
    },
  });

  function broadcast(data) {
    const message = JSON.stringify(data);
    for (const client of players.values()) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(message);
      }
    }
  }

  function broadcastPlayers() {
    broadcast({ type: "update", players: [...players.keys()] });
  }

  webSocketServer.on("connection", (client) => {
    const id = `Guest ${nextPlayerNumber++}`;
    players.set(id, client);
    console.log(`${id} connected`);

    client.send(JSON.stringify({ type: "init", id }));
    broadcastPlayers();

    client.on("message", (rawMessage, isBinary) => {
      if (isBinary) {
        client.send(JSON.stringify({ type: "error", message: "Only text messages are supported." }));
        return;
      }

      let data;
      try {
        data = JSON.parse(rawMessage.toString());
      } catch {
        client.send(JSON.stringify({ type: "error", message: "That message could not be read." }));
        return;
      }

      if (data.type !== "chat" || typeof data.message !== "string") {
        client.send(JSON.stringify({ type: "error", message: "Send a text chat message." }));
        return;
      }

      const message = data.message.trim();
      if (!message) {
        client.send(JSON.stringify({ type: "error", message: "Write a message before sending." }));
        return;
      }
      if (message.length > MAX_MESSAGE_LENGTH) {
        client.send(JSON.stringify({
          type: "error",
          message: `Messages must be ${MAX_MESSAGE_LENGTH} characters or fewer.`,
        }));
        return;
      }

      if (
        data.clientMessageId !== undefined &&
        (typeof data.clientMessageId !== "string" ||
          data.clientMessageId.length > 80)
      ) {
        client.send(JSON.stringify({ type: "error", message: "That message could not be confirmed." }));
        return;
      }

      const chatMessage = {
        type: "chat",
        from: id,
        message,
        sentAt: new Date().toISOString(),
      };
      if (typeof data.clientMessageId === "string") {
        chatMessage.clientMessageId = data.clientMessageId;
      }
      broadcast(chatMessage);
    });

    client.on("error", (error) => {
      console.error(`Connection error for ${id}:`, error.message);
    });

    client.on("close", () => {
      if (players.get(id) !== client) {
        return;
      }
      players.delete(id);
      console.log(`${id} disconnected`);
      broadcastPlayers();
    });
  });

  webSocketServer.on("error", (error) => {
    console.error("Chat WebSocket server error:", error);
  });

  app.webSocketServer = webSocketServer;
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error("PORT must be a number between 0 and 65535.");
    process.exitCode = 1;
  } else {
    const app = createChatServer();
    app.listen(port, "0.0.0.0", () => {
      const address = app.address();
      console.log(`Online Chat is ready at http://localhost:${address.port}`);
      console.log("Other people can join using this computer's network address.");
    });
  }
}

module.exports = { createChatServer };
