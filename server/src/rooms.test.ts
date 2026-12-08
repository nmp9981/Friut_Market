import { describe, expect, it } from 'vitest';
import type { Price } from '@fm/shared';
import { GameError, RoomManager, viewFor, type Room } from './rooms';

function fullRoom(capacity = 5) {
  const rooms = new RoomManager();
  const { room, player: host } = rooms.create('방장', 'basic', capacity);
  for (let i = 1; i < capacity; i++) rooms.join(room.code, `참가자${i}`);
  return { rooms, room, host };
}

describe('RoomManager', () => {
  it('방을 만들면 만든 사람이 방장이다', () => {
    const rooms = new RoomManager();
    const { room, player } = rooms.create('철수', 'vegas', 7);
    expect(room.code).toMatch(/^[A-Z2-9]{4}$/);
    expect(room.hostId).toBe(player.id);
    expect(room.capacity).toBe(7);
  });

  it('범위 밖 인원은 거부한다', () => {
    const rooms = new RoomManager();
    expect(() => rooms.create('철수', 'basic', 4)).toThrow(GameError);
    expect(() => rooms.create('철수', 'basic', 21)).toThrow(GameError);
  });

  it('코드는 대소문자와 공백을 무시한다', () => {
    const rooms = new RoomManager();
    const { room } = rooms.create('철수', 'basic', 5);
    expect(() => rooms.join(` ${room.code.toLowerCase()} `, '영희')).not.toThrow();
  });

  it('같은 이름과 정원 초과를 거부한다', () => {
    const { rooms, room } = fullRoom(5);
    expect(() => rooms.join(room.code, '새사람')).toThrow('가득');
    const other = new RoomManager();
    const r = other.create('철수', 'basic', 5).room;
    expect(() => other.join(r.code, '철수')).toThrow('같은 이름');
  });

  it('토큰으로 같은 자리에 재접속한다', () => {
    const rooms = new RoomManager();
    const { room, player } = rooms.create('철수', 'basic', 5);
    expect(rooms.resume(room.code, player.token).player.id).toBe(player.id);
    expect(() => rooms.resume(room.code, 'wrong')).toThrow(GameError);
  });

  it('방장이 나가면 다음 사람이 방장, 모두 나가면 방이 사라진다', () => {
    const rooms = new RoomManager();
    const { room, player: host } = rooms.create('철수', 'basic', 5);
    const { player: second } = rooms.join(room.code, '영희');
    rooms.leave(room.code, host.id);
    expect(room.hostId).toBe(second.id);
    rooms.leave(room.code, second.id);
    expect(rooms.get(room.code)).toBeUndefined();
  });

  it('방장만, 정원이 찼을 때만 시작한다', () => {
    const rooms = new RoomManager();
    const { room, player: host } = rooms.create('철수', 'basic', 5);
    const { player: guest } = rooms.join(room.code, '영희');
    expect(() => rooms.start(room.code, host.id)).toThrow('모두 모여야');
    for (let i = 0; i < 3; i++) rooms.join(room.code, `참가자${i}`);
    expect(() => rooms.start(room.code, guest.id)).toThrow('방장만');
    rooms.start(room.code, host.id);
    expect(room.phase).toBe('playing');
    expect(room.round).toBe(1);
    expect(room.fruits).toHaveLength(3);
    for (const p of room.players) expect(new Set(p.fruits).size).toBe(2);
  });

  it('시작 후에는 새로 들어올 수 없고 나갈 수도 없다', () => {
    const { rooms, room, host } = fullRoom(5);
    rooms.start(room.code, host.id);
    expect(() => rooms.join(room.code, '늦은사람')).toThrow('이미 시작');
    expect(() => rooms.leave(room.code, host.id)).toThrow('게임 중');
  });
});

/**
 * 5명 방을 시작하고 과일을 정해진 대로 바꿔 놓는다.
 * 사과: p0,p1,p2,p3 / 바나나: p0,p4 / 포도: p1,p2,p3,p4
 */
function startedRoom(mode: 'basic' | 'vegas' = 'basic') {
  const rooms = new RoomManager();
  const { room, player: host } = rooms.create('p0', mode, 5);
  for (let i = 1; i < 5; i++) rooms.join(room.code, `p${i}`);
  rooms.start(room.code, host.id);
  room.fruits = ['사과', '바나나', '포도'];
  const hands = [
    ['사과', '바나나'],
    ['사과', '포도'],
    ['사과', '포도'],
    ['사과', '포도'],
    ['바나나', '포도'],
  ];
  room.players.forEach((p, i) => (p.fruits = [...hands[i]]));
  const ids = room.players.map((p) => p.id);
  return { rooms, room, ids, code: room.code };
}

function bidAll(rooms: RoomManager, code: string, ids: string[], prices: Array<Record<string, Price>>) {
  ids.forEach((id, i) => {
    for (const [fruit, price] of Object.entries(prices[i])) rooms.setPrice(code, id, fruit, price);
  });
}

/** 한 사람이 가진 과일을 모두 확정한다 */
function confirmAllFruits(rooms: RoomManager, room: Room, code: string, id: string) {
  const player = room.players.find((p) => p.id === id)!;
  for (const fruit of [...player.fruits]) if (!player.decided.includes(fruit)) rooms.confirm(code, id, fruit);
}

/** 모두가 같은 가격을 정하고 확정해 라운드를 끝낸다 */
function finishRound(rooms: RoomManager, room: Room, code: string, price: Price = 1000) {
  for (const p of room.players) {
    for (const fruit of p.fruits) if (!p.decided.includes(fruit)) rooms.setPrice(code, p.id, fruit, price);
    confirmAllFruits(rooms, room, code, p.id);
  }
}

describe('라운드 진행', () => {
  it('모두 확정하면 정산하고 결과 화면으로 넘어간다 (기본 모드)', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    bidAll(rooms, code, ids, [
      { 사과: 2000, 바나나: 5000 },
      { 사과: 2000, 포도: 3000 },
      { 사과: 3000, 포도: 1000 },
      { 사과: 5000, 포도: 1000 },
      { 바나나: 4000, 포도: 2000 },
    ]);
    ids.slice(0, 4).forEach((id) => confirmAllFruits(rooms, room, code, id));
    rooms.confirm(code, ids[4], '바나나');
    expect(room.stage).toBe('bidding');
    rooms.confirm(code, ids[4], '포도');
    expect(room.stage).toBe('result');

    // 사과: 2000×4=8000 → p0,p1 4000씩 / 바나나: 4000×2=8000 → p4 / 포도: 1000×4=4000 → p2,p3 2000씩
    expect(room.players.map((p) => p.earnings)).toEqual([4000, 4000, 2000, 2000, 8000]);
    expect(room.results[0].fruits).toEqual([
      { fruit: '사과', holders: 4, display: { kind: 'price', price: 2000 } },
      { fruit: '바나나', holders: 2, display: { kind: 'price', price: 4000 } },
      { fruit: '포도', holders: 4, display: { kind: 'price', price: 1000 } },
    ]);
  });

  it('라스베가스 모드는 낙찰자의 가격을 공개하고, 낙찰자가 없으면 낙찰 없음', () => {
    const { rooms, room, ids, code } = startedRoom('vegas');
    bidAll(rooms, code, ids, [
      { 사과: 2000, 바나나: 3000 },
      { 사과: 2000, 포도: 3000 },
      { 사과: 3000, 포도: 3000 },
      { 사과: 5000, 포도: 5000 },
      { 바나나: 3000, 포도: 5000 },
    ]);
    ids.forEach((id) => confirmAllFruits(rooms, room, code, id));
    expect(room.players.map((p) => p.earnings)).toEqual([0, 0, 8000, 0, 0]);
    expect(room.results[0].fruits.map((f) => f.display)).toEqual([
      { kind: 'price', price: 3000 },
      { kind: 'none' },
      { kind: 'none' },
    ]);
  });

  it('과일별로 확정하고, 확정 상태는 공개, 확정한 과일은 바꿀 수 없다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    expect(() => rooms.confirm(code, ids[0], '사과')).toThrow('가격을 먼저');
    rooms.setPrice(code, ids[0], '사과', 1000);
    rooms.confirm(code, ids[0], '사과');
    expect(room.players[0].confirmed).toBe(false);
    expect(viewFor(room, ids[1]).players[0].decided).toEqual(['사과']);
    expect(() => rooms.setPrice(code, ids[0], '사과', 3000)).toThrow('이미 확정');
    expect(() => rooms.confirm(code, ids[0], '사과')).toThrow('이미 확정');
    rooms.setPrice(code, ids[0], '바나나', 2000);
    rooms.confirm(code, ids[0], '바나나');
    expect(room.players[0].confirmed).toBe(true);
    expect(() => rooms.setPrice(code, ids[0], '바나나', 3000)).toThrow('이미 확정');
  });

  it('모두가 확정하기 전에는 결과로 넘어가지 않고, 방장 마감도 없다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    for (const p of room.players.slice(0, 4)) {
      for (const f of p.fruits) rooms.setPrice(code, p.id, f, 1000);
      confirmAllFruits(rooms, room, code, p.id);
    }
    expect(room.stage).toBe('bidding');
    expect(() => rooms.next(code, ids[0])).toThrow('넘어갈 수 없');
    expect('close' in rooms).toBe(false);
  });

  it('비밀을 건 사람이 있는 과일만 비공개로 표시하고, 비밀은 한 번만 쓴다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    rooms.setSecret(code, ids[1], '사과');
    finishRound(rooms, room, code);
    expect(room.results[0].fruits.map((f) => f.display.kind)).toEqual(['secret', 'price', 'price']);
    expect(room.players[1].usedSecret).toBe(true);

    rooms.next(code, ids[0]);
    expect(() => rooms.setSecret(code, ids[1], '포도')).toThrow('이미 썼');
  });

  it('비밀은 확정하지 않은 과일에만 걸고, 건 과일을 확정하면 고정된다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    rooms.setPrice(code, ids[0], '사과', 1000);
    rooms.confirm(code, ids[0], '사과');
    expect(() => rooms.setSecret(code, ids[0], '사과')).toThrow('이미 확정');
    rooms.setSecret(code, ids[0], '바나나');
    rooms.setSecret(code, ids[0], null);
    expect(room.players[0].secretFruit).toBeNull();

    rooms.setSecret(code, ids[1], '사과');
    rooms.setPrice(code, ids[1], '사과', 1000);
    rooms.confirm(code, ids[1], '사과');
    expect(() => rooms.setSecret(code, ids[1], null)).toThrow('이미 확정');
  });

  it('비밀을 걸었다가 풀면 쓴 것으로 치지 않는다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    rooms.setSecret(code, ids[0], '사과');
    rooms.setSecret(code, ids[0], null);
    finishRound(rooms, room, code);
    expect(room.players[0].usedSecret).toBe(false);
  });

  it('교체: 확정하지 않은 과일을 갖지 않은 과일로 한 번만, 다음 라운드에도 유지', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    expect(() => rooms.exchange(code, ids[0], '사과', '바나나')).toThrow('이미 가진');
    expect(() => rooms.exchange(code, ids[0], '사과', '수박')).toThrow('없는 과일');
    rooms.setPrice(code, ids[0], '바나나', 1000);
    rooms.confirm(code, ids[0], '바나나');
    expect(() => rooms.exchange(code, ids[0], '바나나', '포도')).toThrow('이미 확정');
    rooms.setPrice(code, ids[0], '사과', 1000);
    rooms.exchange(code, ids[0], '사과', '포도');
    expect(room.players[0].fruits).toEqual(['포도', '바나나']);
    expect(room.players[0].prices).toEqual({ 바나나: 1000 });
    expect(room.players[0].usedExchange).toBe(true);
    expect(() => rooms.exchange(code, ids[0], '포도', '사과')).toThrow('이미 썼');

    finishRound(rooms, room, code);
    rooms.next(code, ids[0]);
    expect(room.players[0].fruits).toEqual(['포도', '바나나']);
    expect(room.players[0].decided).toEqual([]);
  });

  it('잘못된 가격과 남의 과일을 거부한다', () => {
    const { rooms, ids, code } = startedRoom('basic');
    expect(() => rooms.setPrice(code, ids[0], '사과', 1500 as Price)).toThrow('1,000원 단위');
    expect(() => rooms.setPrice(code, ids[0], '포도', 1000)).toThrow('내 과일');
    expect(() => rooms.confirm(code, ids[0], '포도')).toThrow('내 과일');
  });

  it('다음 라운드는 방장만 넘긴다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    finishRound(rooms, room, code);
    expect(() => rooms.next(code, ids[1])).toThrow('방장만');
  });

  it('4라운드 뒤 최종 결과, 동점은 공동 승리', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    for (let r = 1; r <= 4; r++) {
      expect(room.round).toBe(r);
      // 사과만 p0·p3 가 5000, 나머지는 모두 1000
      // 사과 1000×4 → p1·p2 2000씩 / 바나나 1000×2 → p0·p4 1000씩 / 포도 1000×4 → p1~p4 1000씩
      for (const p of room.players) {
        for (const f of p.fruits) {
          const price = f === '사과' && (p.id === ids[0] || p.id === ids[3]) ? 5000 : 1000;
          rooms.setPrice(code, p.id, f, price);
        }
        confirmAllFruits(rooms, room, code, p.id);
      }
      rooms.next(code, ids[0]);
    }
    expect(room.phase).toBe('ended');
    const final = viewFor(room, ids[3]).final!;
    const winners = final.filter((s) => s.winner).map((s) => s.name).sort();
    // 라운드당 p0 1000, p1 3000, p2 3000, p3 1000, p4 2000 → p1·p2 공동 1위
    expect(winners).toEqual(['p1', 'p2']);
    expect(room.players.map((p) => p.earnings)).toEqual([4000, 12000, 12000, 4000, 8000]);
  });
});

describe('viewFor', () => {
  it('토큰과 남의 가격·수익·비밀을 담지 않는다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    rooms.setPrice(code, ids[1], '사과', 4000);
    rooms.setSecret(code, ids[1], '포도');
    room.players[1].earnings = 98765;
    const view = viewFor(room, ids[0]);
    const text = JSON.stringify(view);
    for (const p of room.players) expect(text).not.toContain(p.token);
    expect(text).not.toContain('4000');
    expect(text).not.toContain('98765');
    expect(text).not.toContain('포도"}');
    expect(view.you.secretFruit).toBeNull();
    expect(view.final).toBeNull();
  });

  it('내 가격과 수익은 내 화면에 담는다', () => {
    const { rooms, room, ids, code } = startedRoom('basic');
    rooms.setPrice(code, ids[1], '사과', 4000);
    rooms.setSecret(code, ids[1], '포도');
    room.players[1].earnings = 98765;
    const you = viewFor(room, ids[1]).you;
    expect(you.prices).toEqual({ 사과: 4000 });
    expect(you.secretFruit).toBe('포도');
    expect(you.earnings).toBe(98765);
  });
});
