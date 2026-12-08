import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, type Socket } from 'socket.io';
import type { Ack, ClientToServer, JoinResult, ServerToClient } from '@fm/shared';
import { GameError, RoomManager, viewFor, type Player, type Room } from './rooms';

interface SocketData {
  code?: string;
  playerId?: string;
}

type GameSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

const PORT = Number(process.env.PORT ?? 3001);
/** 모두 접속이 끊긴 방을 지우기까지의 시간 */
const EMPTY_ROOM_TTL_MS = 30 * 60 * 1000;

const app = express();
const httpServer = createServer(app);
const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(httpServer);
const rooms = new RoomManager();
const cleanupTimers = new Map<string, NodeJS.Timeout>();

// 배포 서비스의 상태 확인용
app.get('/healthz', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

// 빌드한 클라이언트가 있으면 같은 주소에서 제공한다(배포용).
const clientDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

function broadcast(room: Room): void {
  for (const p of room.players) {
    if (p.socketId) io.to(p.socketId).emit('room:state', viewFor(room, p.id));
  }
}

function attach(socket: GameSocket, room: Room, player: Player): JoinResult {
  const previous = player.socketId;
  if (previous && previous !== socket.id) io.sockets.sockets.get(previous)?.disconnect(true);
  player.socketId = socket.id;
  socket.data.code = room.code;
  socket.data.playerId = player.id;
  const timer = cleanupTimers.get(room.code);
  if (timer) {
    clearTimeout(timer);
    cleanupTimers.delete(room.code);
  }
  broadcast(room);
  return { code: room.code, token: player.token };
}

function scheduleCleanup(room: Room): void {
  if (room.players.some((p) => p.socketId)) return;
  if (cleanupTimers.has(room.code)) return;
  cleanupTimers.set(
    room.code,
    setTimeout(() => {
      cleanupTimers.delete(room.code);
      const current = rooms.get(room.code);
      if (current && !current.players.some((p) => p.socketId)) rooms.remove(room.code);
    }, EMPTY_ROOM_TTL_MS),
  );
}

/** 처리 중 생긴 GameError 는 사용자에게 보여 줄 문장으로, 그 밖의 오류는 일반 문장으로 돌려준다. */
function handle<T extends object>(ack: unknown, work: () => T): void {
  const reply = typeof ack === 'function' ? (ack as (res: Ack<T>) => void) : () => {};
  try {
    reply({ ok: true, ...work() });
  } catch (err) {
    if (err instanceof GameError) {
      reply({ ok: false, error: err.message });
    } else {
      console.error(err);
      reply({ ok: false, error: '서버 오류가 났습니다.' });
    }
  }
}

function current(socket: GameSocket): { room: Room; player: Player } {
  const { code, playerId } = socket.data;
  const room = code ? rooms.get(code) : undefined;
  const player = room?.players.find((p) => p.id === playerId);
  if (!room || !player) throw new GameError('방에 들어가 있지 않습니다.');
  return { room, player };
}

io.on('connection', (socket: GameSocket) => {
  socket.on('room:create', (req, ack) =>
    handle(ack, () => {
      const { room, player } = rooms.create(req?.name, req?.mode, Number(req?.capacity));
      return attach(socket, room, player);
    }),
  );

  socket.on('room:join', (req, ack) =>
    handle(ack, () => {
      const { room, player } = rooms.join(req?.code, req?.name);
      return attach(socket, room, player);
    }),
  );

  socket.on('room:resume', (req, ack) =>
    handle(ack, () => {
      const { room, player } = rooms.resume(req?.code, req?.token);
      return attach(socket, room, player);
    }),
  );

  socket.on('room:leave', (ack) =>
    handle(ack, () => {
      const { room, player } = current(socket);
      const { room: remaining } = rooms.leave(room.code, player.id);
      socket.data = {};
      if (remaining) broadcast(remaining);
      return {};
    }),
  );

  socket.on('room:start', (ack) =>
    handle(ack, () => {
      const { room, player } = current(socket);
      broadcast(rooms.start(room.code, player.id));
      return {};
    }),
  );


  /** 현재 방에 대한 동작을 처리하고 모두에게 새 상태를 보낸다. */
  const act = (ack: unknown, work: (room: Room, player: Player) => Room) =>
    handle(ack, () => {
      const { room, player } = current(socket);
      broadcast(work(room, player));
      return {};
    });

  socket.on('game:price', (req, ack) =>
    act(ack, (room, player) => rooms.setPrice(room.code, player.id, req?.fruit, req?.price)),
  );
  socket.on('game:exchange', (req, ack) =>
    act(ack, (room, player) => rooms.exchange(room.code, player.id, req?.from, req?.to)),
  );
  socket.on('game:secret', (req, ack) =>
    act(ack, (room, player) => rooms.setSecret(room.code, player.id, req?.fruit ?? null)),
  );
  socket.on('game:confirm', (req, ack) =>
    act(ack, (room, player) => rooms.confirm(room.code, player.id, req?.fruit)),
  );
  socket.on('game:next', (ack) => act(ack, (room, player) => rooms.next(room.code, player.id)));

  socket.on('disconnect', () => {
    const { code, playerId } = socket.data;
    const room = code ? rooms.get(code) : undefined;
    const player = room?.players.find((p) => p.id === playerId);
    if (!room || !player || player.socketId !== socket.id) return;
    player.socketId = null;
    broadcast(room);
    scheduleCleanup(room);
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`과일 시장 서버: http://localhost:${PORT}`);
});
