import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { Server } from "socket.io";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Initialize Fastify
const fastify = Fastify({ logger: true });

let players = {};
let playerSides = {}; // Track which side each player controls
let gameState = {
  ball: { x: 300, y: 200, vx: 3, vy: 2 },
  paddles: { left: { y: 160 }, right: { y: 160 } },
  score: { left: 0, right: 0 },
};

const PADDLE_HEIGHT = 80;
const PADDLE_WIDTH = 10;
const BALL_RADIUS = 8;
const CANVAS_WIDTH = 600;
const CANVAS_HEIGHT = 400;

// Register static files
await fastify.register(fastifyStatic, {
  root: join(__dirname, "public"),
  prefix: "/",
});

// Create HTTP server & bind socket.io
const server = fastify.server;
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

io.on("connection", (socket) => {
  const playerId = socket.id;
  players[playerId] = socket;

  // Assign side
  let assignedSide = null;
  const activeSides = Object.values(playerSides);

  if (!activeSides.includes("left")) {
    assignedSide = "left";
  } else if (!activeSides.includes("right")) {
    assignedSide = "right";
  } else {
    assignedSide = "left"; // fallback (spectator)
  }

  playerSides[playerId] = assignedSide;

  console.log(
    `Player ${playerId} connected and assigned to ${assignedSide} side`
  );

  // Send assignment
  socket.emit("assignment", { side: assignedSide });

  // Handle paddle movement
  socket.on("move", (data) => {
    const playerSide = playerSides[playerId];
    if (data.side === playerSide && gameState.paddles[data.side]) {
      gameState.paddles[data.side].y = Math.max(
        0,
        Math.min(CANVAS_HEIGHT - PADDLE_HEIGHT, data.y)
      );
    }
  });

  socket.on("disconnect", () => {
    console.log(
      `Player ${playerId} (${playerSides[playerId] || "unknown"}) disconnected`
    );
    delete players[playerId];
    delete playerSides[playerId];
  });
});

function resetBall() {
  gameState.ball.x = CANVAS_WIDTH / 2;
  gameState.ball.y = CANVAS_HEIGHT / 2;
  gameState.ball.vx = (Math.random() > 0.5 ? 1 : -1) * 3;
  gameState.ball.vy = (Math.random() - 0.5) * 4;
}

// Physics loop + broadcast
setInterval(() => {
  // Update ball
  gameState.ball.x += gameState.ball.vx;
  gameState.ball.y += gameState.ball.vy;

  // Bounce top/bottom
  if (
    gameState.ball.y - BALL_RADIUS < 0 ||
    gameState.ball.y + BALL_RADIUS > CANVAS_HEIGHT
  ) {
    gameState.ball.vy *= -1;
  }

  // Left paddle collision
  if (
    gameState.ball.x - BALL_RADIUS <= 20 + PADDLE_WIDTH &&
    gameState.ball.y >= gameState.paddles.left.y &&
    gameState.ball.y <= gameState.paddles.left.y + PADDLE_HEIGHT &&
    gameState.ball.vx < 0
  ) {
    gameState.ball.vx *= -1;
    const hitPos =
      (gameState.ball.y - gameState.paddles.left.y - PADDLE_HEIGHT / 2) /
      (PADDLE_HEIGHT / 2);
    gameState.ball.vy += hitPos * 2;
  }

  // Right paddle collision
  if (
    gameState.ball.x + BALL_RADIUS >= CANVAS_WIDTH - 20 - PADDLE_WIDTH &&
    gameState.ball.y >= gameState.paddles.right.y &&
    gameState.ball.y <= gameState.paddles.right.y + PADDLE_HEIGHT &&
    gameState.ball.vx > 0
  ) {
    gameState.ball.vx *= -1;
    const hitPos =
      (gameState.ball.y - gameState.paddles.right.y - PADDLE_HEIGHT / 2) /
      (PADDLE_HEIGHT / 2);
    gameState.ball.vy += hitPos * 2;
  }

  // Scoring
  if (gameState.ball.x < 0) {
    gameState.score.right++;
    resetBall();
  } else if (gameState.ball.x > CANVAS_WIDTH) {
    gameState.score.left++;
    resetBall();
  }

  // Broadcast state
  io.emit("state", {
    state: gameState,
    playerCount: Object.keys(players).length,
    activeSides: Object.values(playerSides),
  });
}, 16);

// Start Fastify
fastify.listen({ port: 3000, host: "127.0.0.1" }, (err, address) => {
  if (err) {
    fastify.log.error(err);
    process.exit(1);
  }
  console.log("🚀 Pong server running on", address);
  console.log("📡 Socket.IO endpoint ready");
});
