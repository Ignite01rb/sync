import { io } from "socket.io-client";

const SERVER_URL = import.meta.env.DEV
  ? "http://localhost:5000"
  : "https://collab-code-platform.onrender.com";

const socket = io(SERVER_URL, {
  autoConnect: false,        // 🔥 don't connect until we call socket.connect()
  transports: ["websocket", "polling"],  // 🔥 polling fallback
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 1000,
});

export default socket;