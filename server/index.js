const express = require("express");
const cors = require("cors");
const http = require("http");
const { Server } = require("socket.io");
const { exec } = require("child_process");
const fs = require("fs");
const path = require("path");
const axios = require("axios");

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  transports: ["websocket", "polling"],
});

const usersInRoom = {};

io.on("connection", (socket) => {
  console.log("⚡ connected:", socket.id);

  socket.on("join_room", ({ roomId, username }) => {
    socket.join(roomId);
    if (!usersInRoom[roomId]) usersInRoom[roomId] = [];
    const alreadyIn = usersInRoom[roomId].some((u) => u.id === socket.id);
    if (alreadyIn) return;
    usersInRoom[roomId].forEach((u) => {
      io.to(u.id).emit("new-peer-joined", { newPeerId: socket.id });
    });
    usersInRoom[roomId].push({ id: socket.id, username });
    io.to(roomId).emit("room_users", usersInRoom[roomId]);
  });

  socket.on("leave_room", (roomId) => handleLeave(socket, roomId));
  socket.on("code_change", ({ roomId, code }) => socket.to(roomId).emit("code_update", code));
  socket.on("send_message", ({ roomId, username, message }) => io.to(roomId).emit("receive_message", { username, message }));
  socket.on("speaking", ({ roomId, username }) => socket.to(roomId).emit("speaking", username));

  socket.on("video-offer", ({ offer, to }) => socket.to(to).emit("video-offer", { offer, from: socket.id }));
  socket.on("video-answer", ({ answer, to }) => socket.to(to).emit("video-answer", { answer, from: socket.id }));
  socket.on("ice-candidate", ({ candidate, to }) => socket.to(to).emit("ice-candidate", { candidate, from: socket.id }));
  socket.on("peer-media-state", ({ micOn, videoOn, roomId }) => {
    socket.to(roomId).emit("peer-media-state", { from: socket.id, micOn, videoOn });
  });

  socket.on("draw", (data) => socket.to(data.roomId).emit("draw", data));
  socket.on("undo", ({ roomId }) => socket.to(roomId).emit("undo"));
  socket.on("redo", ({ roomId, stroke }) => socket.to(roomId).emit("redo", stroke));
  socket.on("clear", ({ roomId }) => socket.to(roomId).emit("clear"));

  socket.on("disconnect", () => {
    for (const roomId in usersInRoom) handleLeave(socket, roomId);
  });
});

function handleLeave(socket, roomId) {
  if (!usersInRoom[roomId]) return;
  usersInRoom[roomId] = usersInRoom[roomId].filter((u) => u.id !== socket.id);
  io.to(roomId).emit("room_users", usersInRoom[roomId]);
  socket.to(roomId).emit("user-disconnected", socket.id);
  if (usersInRoom[roomId].length === 0) delete usersInRoom[roomId];
}

// ─── Judge0 language IDs ───────────────────────────────────
const LANG_MAP = { javascript: 63, python: 71, cpp: 54, java: 62 };

// ─── Code Runner ──────────────────────────────────────────
const TEMP_DIR = path.join(__dirname, "temp");
if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR);

app.post("/run", async (req, res) => {
  const { code, language } = req.body;

  // 🔥 JavaScript — run locally
  if (language === "javascript") {
    const file = path.join(TEMP_DIR, `temp_${Date.now()}.js`);
    fs.writeFileSync(file, code);
    exec(`node ${file}`, { timeout: 5000 }, (err, stdout, stderr) => {
      const output = err ? (stderr || err.message) : (stdout?.trim() || "No output");
      res.json({ output });
      fs.unlink(file, () => {});
    });
    return;
  }

  // 🔥 Python, C++, Java — Piston API (free, no key needed)
  const langMap = {
    python:  { language: "python",     version: "3.10.0"  },
    cpp:     { language: "cpp",        version: "10.2.0"  },
    java:    { language: "java",       version: "15.0.2"  },
  };

  const lang = langMap[language];
  if (!lang) return res.json({ output: "⚠️ Language not supported" });

  try {
    const response = await axios.post(
      "https://emkc.org/api/v2/piston/execute",
      {
        language: lang.language,
        version: lang.version,
        files: [{ content: code }],
      },
      { timeout: 15000 }
    );

    const result = response.data.run;
    const output =
      result.stdout?.trim() ||
      result.stderr?.trim() ||
      "No output";

    res.json({ output });
  } catch (e) {
    console.error("Piston error:", e.message);
    res.json({ output: "Execution error: " + e.message });
  }
});

// 🔥 Keep-alive ping — stops Render free tier from spinning down
setInterval(() => console.log("💓 keep-alive"), 14 * 60 * 1000);

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log(`🚀 Server on port ${PORT}`));