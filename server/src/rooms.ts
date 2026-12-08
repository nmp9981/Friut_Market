// 방과 게임 상태 관리. 소켓과 무관한 순수 로직이라 시험에서 바로 쓴다.

import { randomInt, randomUUID } from 'node:crypto';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROUNDS,
  distributeFruits,
  findWinners,
  isPrice,
  settleFruit,
  type Bid,
  type FruitResult,
  type Mode,
  type Phase,
  type Price,
  type PriceDisplay,
  type RoomView,
  type RoundResult,
  type Stage,
} from '@fm/shared';

export interface Player {
  id: string;
  token: string;
  name: string;
  socketId: string | null;
  fruits: string[];
  usedExchange: boolean;
  usedSecret: boolean;
  earnings: number;
  /** 이번 라운드 가격 */
  prices: Record<string, Price>;
  /** 이번 라운드에 확정한 과일 - 공개 정보 */
  decided: string[];
  /** 과일 2종류를 모두 확정했는지 */
  confirmed: boolean;
  /** 이번 라운드에 비밀을 건 과일 */
  secretFruit: string | null;
  /** 라운드별로 받은 금액 */
  roundPayouts: number[];
}

export interface Room {
  code: string;
  mode: Mode;
  capacity: number;
  phase: Phase;
  stage: Stage;
  round: number;
  fruits: string[];
  hostId: string;
  players: Player[];
  results: RoundResult[];
}

export class GameError extends Error {}

type Rng = () => number;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const NAME_MAX = 12;

export class RoomManager {
  private rooms = new Map<string, Room>();

  constructor(private readonly rng: Rng = Math.random) {}

  get(code: string): Room | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  get size(): number {
    return this.rooms.size;
  }

  // ---------- 대기실 ----------

  create(name: string, mode: Mode, capacity: number): { room: Room; player: Player } {
    if (mode !== 'basic' && mode !== 'vegas') throw new GameError('모드를 골라 주세요.');
    if (!Number.isInteger(capacity) || capacity < MIN_PLAYERS || capacity > MAX_PLAYERS) {
      throw new GameError(`인원은 ${MIN_PLAYERS}~${MAX_PLAYERS}명 사이로 정해 주세요.`);
    }
    const player = newPlayer(validateName(name));
    const room: Room = {
      code: this.newCode(),
      mode,
      capacity,
      phase: 'lobby',
      stage: 'bidding',
      round: 0,
      fruits: [],
      hostId: player.id,
      players: [player],
      results: [],
    };
    this.rooms.set(room.code, room);
    return { room, player };
  }

  join(code: string, name: string): { room: Room; player: Player } {
    const room = this.require(code);
    if (room.phase !== 'lobby') throw new GameError('이미 시작한 게임입니다.');
    if (room.players.length >= room.capacity) throw new GameError('방이 가득 찼습니다.');
    const clean = validateName(name);
    if (room.players.some((p) => p.name === clean)) throw new GameError('같은 이름이 이미 있습니다.');
    const player = newPlayer(clean);
    room.players.push(player);
    return { room, player };
  }

  resume(code: string, token: string): { room: Room; player: Player } {
    const room = this.require(code);
    const player = room.players.find((p) => p.token === token);
    if (!player) throw new GameError('이전 접속 정보를 찾을 수 없습니다.');
    return { room, player };
  }

  /** 대기실과 게임 종료 뒤에만 자리를 비운다. 게임 중에는 재접속으로 돌아온다. */
  leave(code: string, playerId: string): { room: Room | undefined } {
    const room = this.require(code);
    if (room.phase === 'playing') throw new GameError('게임 중에는 나갈 수 없습니다.');
    room.players = room.players.filter((p) => p.id !== playerId);
    if (room.players.length === 0) {
      this.rooms.delete(room.code);
      return { room: undefined };
    }
    if (room.hostId === playerId) room.hostId = room.players[0].id;
    return { room };
  }

  start(code: string, playerId: string): Room {
    const room = this.require(code);
    this.requireHost(room, playerId, '시작');
    if (room.phase !== 'lobby') throw new GameError('이미 시작했습니다.');
    if (room.players.length !== room.capacity) {
      throw new GameError(`${room.capacity}명이 모두 모여야 시작할 수 있습니다.`);
    }
    const { fruits, hands } = distributeFruits(
      room.players.map((p) => p.id),
      this.rng,
    );
    room.fruits = fruits;
    for (const p of room.players) p.fruits = [...hands[p.id]];
    room.phase = 'playing';
    room.stage = 'bidding';
    room.round = 1;
    return room;
  }

  // ---------- 라운드 ----------

  setPrice(code: string, playerId: string, fruit: string, price: Price): Room {
    const { room, player } = this.bidder(code, playerId);
    this.requireOpenFruit(player, fruit);
    if (!isPrice(price)) throw new GameError('가격은 1,000~5,000원 사이 1,000원 단위입니다.');
    player.prices[fruit] = price;
    return room;
  }

  /** 교체: 아직 확정하지 않은 과일만 내줄 수 있다. */
  exchange(code: string, playerId: string, from: string, to: string): Room {
    const { room, player } = this.bidder(code, playerId);
    if (player.usedExchange) throw new GameError('교체는 이미 썼습니다.');
    this.requireOpenFruit(player, from);
    const index = player.fruits.indexOf(from);
    if (!room.fruits.includes(to)) throw new GameError('이번 게임에 없는 과일입니다.');
    if (player.fruits.includes(to)) throw new GameError('이미 가진 과일로는 바꿀 수 없습니다.');
    player.fruits[index] = to;
    delete player.prices[from];
    if (player.secretFruit === from) player.secretFruit = null;
    player.usedExchange = true;
    return room;
  }

  /** 비밀: 확정하지 않은 과일에만 걸고, 건 과일을 확정하면 고정된다. */
  setSecret(code: string, playerId: string, fruit: string | null): Room {
    const { room, player } = this.bidder(code, playerId);
    if (player.usedSecret) throw new GameError('비밀은 이미 썼습니다.');
    if (player.secretFruit !== null && player.decided.includes(player.secretFruit)) {
      throw new GameError('비밀을 건 과일을 이미 확정했습니다.');
    }
    if (fruit !== null) this.requireOpenFruit(player, fruit);
    player.secretFruit = fruit;
    return room;
  }

  /** 과일 하나를 확정한다. 모든 사람이 모든 과일을 확정해야 정산한다(방장 마감 없음). */
  confirm(code: string, playerId: string, fruit: string): Room {
    const { room, player } = this.bidder(code, playerId);
    this.requireOpenFruit(player, fruit);
    if (player.prices[fruit] === undefined) throw new GameError('가격을 먼저 골라 주세요.');
    player.decided.push(fruit);
    player.confirmed = player.fruits.every((f) => player.decided.includes(f));
    if (room.players.every((p) => p.confirmed)) this.settle(room);
    return room;
  }

  next(code: string, playerId: string): Room {
    const room = this.require(code);
    this.requireHost(room, playerId, '진행');
    if (room.phase !== 'playing' || room.stage !== 'result') throw new GameError('지금은 넘어갈 수 없습니다.');
    if (room.round >= ROUNDS) {
      room.phase = 'ended';
      return room;
    }
    room.round += 1;
    room.stage = 'bidding';
    for (const p of room.players) {
      p.prices = {};
      p.decided = [];
      p.confirmed = false;
      p.secretFruit = null;
    }
    return room;
  }

  remove(code: string): void {
    this.rooms.delete(normalizeCode(code));
  }

  /** 모두 확정한 뒤 과일별로 정산하고 결과 화면으로 넘긴다. */
  private settle(room: Room): void {
    const payouts = new Map<string, number>(room.players.map((p) => [p.id, 0]));
    const fruits: FruitResult[] = room.fruits.map((fruit) => {
      const holders = room.players.filter((p) => p.fruits.includes(fruit));
      const bids: Bid[] = holders.map((p) => ({ playerId: p.id, price: p.prices[fruit] }));
      const result = settleFruit(room.mode, bids);
      for (const [id, amount] of Object.entries(result.payouts)) payouts.set(id, payouts.get(id)! + amount);

      const secret = holders.some((p) => p.secretFruit === fruit);
      const display: PriceDisplay = secret
        ? { kind: 'secret' }
        : result.winningPrice !== null
          ? { kind: 'price', price: result.winningPrice }
          : { kind: 'none' };
      return { fruit, holders: bids.length, display };
    });

    for (const p of room.players) {
      const amount = payouts.get(p.id)!;
      p.earnings += amount;
      p.roundPayouts.push(amount);
      if (p.secretFruit !== null) p.usedSecret = true;
    }
    room.results.push({ round: room.round, fruits });
    room.stage = 'result';
  }

  private bidder(code: string, playerId: string): { room: Room; player: Player } {
    const room = this.require(code);
    if (room.phase !== 'playing' || room.stage !== 'bidding') throw new GameError('지금은 가격을 정할 수 없습니다.');
    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new GameError('방에 없는 플레이어입니다.');
    if (player.confirmed) throw new GameError('이미 확정했습니다.');
    return { room, player };
  }

  private requireOpenFruit(player: Player, fruit: string): void {
    if (!player.fruits.includes(fruit)) throw new GameError('내 과일이 아닙니다.');
    if (player.decided.includes(fruit)) throw new GameError(`${fruit}은(는) 이미 확정했습니다.`);
  }

  private requireHost(room: Room, playerId: string, action: string): void {
    if (room.hostId !== playerId) throw new GameError(`방장만 ${action}할 수 있습니다.`);
  }

  private require(code: string): Room {
    const room = this.get(code);
    if (!room) throw new GameError('방을 찾을 수 없습니다.');
    return room;
  }

  private newCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_CHARS[randomInt(CODE_CHARS.length)];
      if (!this.rooms.has(code)) return code;
    }
  }
}

/** 플레이어 한 명에게 보낼 화면 정보. 남의 가격, 수익, 비밀 사용은 담지 않는다(최종 결과의 수익은 예외). */
export function viewFor(room: Room, playerId: string): RoomView {
  const me = room.players.find((p) => p.id === playerId);
  let final: RoomView['final'] = null;
  if (room.phase === 'ended') {
    const winners = new Set(findWinners(Object.fromEntries(room.players.map((p) => [p.id, p.earnings]))));
    final = [...room.players]
      .sort((a, b) => b.earnings - a.earnings)
      .map((p) => ({ id: p.id, name: p.name, earnings: p.earnings, winner: winners.has(p.id) }));
  }
  return {
    code: room.code,
    mode: room.mode,
    capacity: room.capacity,
    phase: room.phase,
    stage: room.stage,
    round: room.round,
    fruits: room.fruits,
    players: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      connected: p.socketId !== null,
      isHost: p.id === room.hostId,
      fruits: p.fruits,
      usedExchange: p.usedExchange,
      decided: p.decided,
      confirmed: p.confirmed,
    })),
    results: room.results,
    you: {
      id: playerId,
      isHost: playerId === room.hostId,
      prices: me?.prices ?? {},
      confirmed: me?.confirmed ?? false,
      secretFruit: me?.secretFruit ?? null,
      usedSecret: me?.usedSecret ?? false,
      usedExchange: me?.usedExchange ?? false,
      earnings: me?.earnings ?? 0,
      roundPayouts: me?.roundPayouts ?? [],
    },
    final,
  };
}

export function normalizeCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

function validateName(name: string): string {
  const clean = String(name ?? '').trim();
  if (clean.length === 0) throw new GameError('이름을 입력해 주세요.');
  if (clean.length > NAME_MAX) throw new GameError(`이름은 ${NAME_MAX}자 이하로 입력해 주세요.`);
  return clean;
}

function newPlayer(name: string): Player {
  return {
    id: randomUUID(),
    token: randomUUID(),
    name,
    socketId: null,
    fruits: [],
    usedExchange: false,
    usedSecret: false,
    earnings: 0,
    prices: {},
    decided: [],
    confirmed: false,
    secretFruit: null,
    roundPayouts: [],
  };
}
