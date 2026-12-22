const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.static("public"));
app.get("/health", (_req, res) => res.json({ ok: true }));

function makeCode() {
  let code;
  do { code = crypto.randomBytes(3).toString("hex").toUpperCase(); }
  while (rooms.has(code));
  return code;
}
function publicMembers(room) {
  return [...room.members.values()].map(({ id, name }) => ({ id, name }));
}

io.on("connection", socket => {
  socket.on("create-room", ({ name }, reply = () => {}) => {
    name = String(name || "").trim().slice(0, 24);
    if (!name) return reply({ ok: false, error: "Enter your name first." });
    const code = makeCode();
    rooms.set(code, { members: new Map() });
    joinRoom(socket, code, name, reply);
  });

  socket.on("join-room", ({ code, name }, reply = () => {}) => {
    code = String(code || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0, 24);
    if (!name) return reply({ ok: false, error: "Enter your name first." });
    if (!rooms.has(code)) return reply({ ok: false, error: "Room not found. Check the code or create a room." });
    joinRoom(socket, code, name, reply);
  });

  function joinRoom(sock, code, name, reply) {
    const room = rooms.get(code);
    if (room.members.size >= 8) return reply({ ok: false, error: "This room is full (8 people maximum)." });
    if (sock.data.room) leaveRoom(sock);
    sock.join(code);
    sock.data.room = code;
    sock.data.name = name;
    room.members.set(sock.id, { id: sock.id, name });
    sock.to(code).emit("member-joined", { id: sock.id, name });
    io.to(code).emit("members", publicMembers(room));
    reply({ ok: true, code, id: sock.id, members: publicMembers(room) });
  }

  socket.on("chat-message", text => {
    const code = socket.data.room;
    if (!code || !rooms.has(code)) return;
    text = String(text || "").trim().slice(0, 1500);
    if (!text) return;
    io.to(code).emit("chat-message", {
      id: crypto.randomUUID(), from: socket.id, name: socket.data.name,
      text, time: new Date().toISOString()
    });
  });

  socket.on("call-signal", ({ to, signal }) => {
    if (!socket.data.room || !to || !signal) return;
    io.to(to).emit("call-signal", { from: socket.id, name: socket.data.name, signal });
  });

  socket.on("leave-room", () => leaveRoom(socket));
  socket.on("disconnect", () => leaveRoom(socket));

  function leaveRoom(sock) {
    const code = sock.data.room;
    if (!code) return;
    sock.to(code).emit("member-left", { id: sock.id, name: sock.data.name });
    sock.leave(code);
    sock.data.room = null;
    const room = rooms.get(code);
    if (room) {
      room.members.delete(sock.id);
      if (!room.members.size) rooms.delete(code);
      else io.to(code).emit("members", publicMembers(room));
    }
  }
});

server.listen(PORT, "0.0.0.0", () => console.log(`Connect is running on port ${PORT}`));