"use strict";

const connection = document.querySelector("#connection");
const connectionLabel = document.querySelector("#connection-label");
const retryCountdown = document.querySelector("#retry-countdown");
const retryButton = document.querySelector("#retry-button");
const playersList = document.querySelector("#players");
const playerCount = document.querySelector("#player-count");
const peopleNote = document.querySelector("#people-note");
const peopleAnnouncement = document.querySelector("#people-announcement");
const messagesList = document.querySelector("#chat-messages");
const emptyState = document.querySelector("#empty-state");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const sendButton = document.querySelector("#send-button");
const characterCount = document.querySelector("#character-count");
const composerHint = document.querySelector("#composer-hint");

let socket = null;
let myId = null;
let retryDelay = 1000;
let retryTimer = null;
let retryCountdownTimer = null;
let knownPlayers = null;
let pendingSend = null;
let messageSequence = 0;

function setConnection(state, label) {
  connection.dataset.state = state;
  connectionLabel.textContent = label;
  retryButton.hidden = state !== "disconnected" && state !== "error";
  chatInput.disabled = state !== "connected" || pendingSend !== null;
  updateSendButton();
}

function updateSendButton() {
  sendButton.disabled =
    !socket ||
    socket.readyState !== WebSocket.OPEN ||
    pendingSend !== null ||
    !chatInput.value.trim();
  characterCount.textContent = `${chatInput.value.length} / 500`;
}

function renderPlayers(players) {
  const currentPlayers = new Set(players);
  if (knownPlayers === null) {
    peopleAnnouncement.textContent =
      players.length === 1
        ? `Connected as ${players[0]}. You're the only person here.`
        : `Connected. ${players.length} people are here.`;
  } else {
    const joined = players.filter((id) => !knownPlayers.has(id));
    const left = [...knownPlayers].filter((id) => !currentPlayers.has(id));
    if (joined.length) {
      peopleAnnouncement.textContent = `${joined.join(", ")} joined the room.`;
    } else if (left.length) {
      peopleAnnouncement.textContent = `${left.join(", ")} left the room.`;
    }
  }
  knownPlayers = currentPlayers;
  peopleNote.textContent = "Messages are shared with everyone in this room.";
  playersList.replaceChildren();
  playerCount.textContent = String(players.length);

  for (const id of players) {
    const item = document.createElement("li");
    item.className = "person";
    if (id === myId) {
      item.classList.add("is-you");
    }

    const avatar = document.createElement("span");
    avatar.className = "person-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = id.slice(0, 1);

    const name = document.createElement("span");
    name.className = "person-name";
    name.textContent = id;
    item.append(avatar, name);

    if (id === myId) {
      const youTag = document.createElement("span");
      youTag.className = "you-tag";
      youTag.textContent = "You";
      item.append(youTag);
    }

    playersList.append(item);
  }
}

function renderMessage(data) {
  emptyState?.remove();

  const item = document.createElement("li");
  item.className = "message";
  if (data.from === myId) {
    item.classList.add("is-you");
  }

  const avatar = document.createElement("span");
  avatar.className = "message-avatar";
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = String(data.from).slice(0, 1);

  const content = document.createElement("div");
  content.className = "message-content";

  const meta = document.createElement("div");
  meta.className = "message-meta";
  const sender = document.createElement("span");
  sender.className = "message-sender";
  sender.textContent = data.from === myId ? "You" : data.from;
  const timestamp = document.createElement("time");
  timestamp.className = "message-time";
  const date = new Date(data.sentAt);
  timestamp.dateTime = Number.isNaN(date.getTime())
    ? new Date().toISOString()
    : date.toISOString();
  timestamp.textContent = Number.isNaN(date.getTime())
    ? "now"
    : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  meta.append(sender, timestamp);

  const text = document.createElement("div");
  text.className = "message-text";
  text.textContent = data.message;
  content.append(meta, text);
  item.append(avatar, content);
  messagesList.append(item);
  messagesList.scrollTop = messagesList.scrollHeight;
}

function handleMessage(event) {
  let data;
  try {
    data = JSON.parse(event.data);
  } catch (error) {
    console.error("The chat server sent invalid data.", error);
    pendingSend = null;
    composerHint.textContent = "Your message is still here. Retry when connected.";
    setConnection("error", "Received invalid server data");
    return;
  }

  if (data.type === "init" && typeof data.id === "string") {
    myId = data.id;
  } else if (data.type === "update" && Array.isArray(data.players)) {
    renderPlayers(data.players.filter((id) => typeof id === "string"));
  } else if (
    data.type === "chat" &&
    typeof data.from === "string" &&
    typeof data.message === "string"
  ) {
    renderMessage(data);
    if (pendingSend && data.clientMessageId === pendingSend.id) {
      pendingSend = null;
      chatInput.value = "";
      composerHint.textContent = "Message sent.";
      setConnection("connected", "Connected");
    }
  } else if (data.type === "error" && typeof data.message === "string") {
    pendingSend = null;
    composerHint.textContent = "Your message is still here. Retry when connected.";
    setConnection("error", data.message);
  }
}

function connect() {
  clearTimeout(retryTimer);
  clearInterval(retryCountdownTimer);
  retryCountdown.textContent = "";
  setConnection("connecting", "Connecting…");
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const currentSocket = new WebSocket(`${protocol}//${window.location.host}`);
  socket = currentSocket;

  currentSocket.addEventListener("open", () => {
    if (socket !== currentSocket) {
      return;
    }
    retryDelay = 1000;
    setConnection("connected", "Connected");
    peopleNote.textContent = "Messages are shared with everyone in this room.";
    if (chatInput.value.trim()) {
      composerHint.textContent = "Connection restored. Your draft is still here.";
    }
  });
  currentSocket.addEventListener("message", handleMessage);
  currentSocket.addEventListener("error", (error) => {
    console.error("The chat connection encountered an error.", error);
  });
  currentSocket.addEventListener("close", () => {
    if (socket !== currentSocket) {
      return;
    }
    pendingSend = null;
    knownPlayers = null;
    peopleNote.textContent = "Connection lost. This list may be out of date.";
    if (chatInput.value.trim()) {
      composerHint.textContent = "Connection lost. Your draft is still here.";
    }
    myId = null;
    setConnection("disconnected", "Connection lost");

    const retryAt = Date.now() + retryDelay;
    const updateCountdown = () => {
      const secondsLeft = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
      retryCountdown.textContent = `Retrying in ${secondsLeft}s`;
    };
    updateCountdown();
    retryCountdownTimer = window.setInterval(updateCountdown, 250);
    retryTimer = window.setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 15000);
  });
}

function retryNow() {
  clearTimeout(retryTimer);
  clearInterval(retryCountdownTimer);
  retryDelay = 1000;

  const previousSocket = socket;
  socket = null;
  if (
    previousSocket &&
    previousSocket.readyState !== WebSocket.CLOSED &&
    previousSocket.readyState !== WebSocket.CLOSING
  ) {
    previousSocket.close(4000, "Manual reconnect");
  }
  connect();
}

chatInput.addEventListener("input", updateSendButton);
retryButton.addEventListener("click", retryNow);

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = chatInput.value.trim();
  if (!message || !socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  const id = `${Date.now().toString(36)}-${(++messageSequence).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  pendingSend = { id };
  try {
    socket.send(JSON.stringify({ type: "chat", message, clientMessageId: id }));
    composerHint.textContent = "Sending…";
    setConnection("connected", "Connected");
  } catch (error) {
    pendingSend = null;
    composerHint.textContent = "Message not sent. Your draft is still here; try again.";
    setConnection("error", "Message not sent");
    console.error("Could not send the chat message.", error);
  }
});

connect();
