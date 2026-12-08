import { describe, expect, it } from 'vitest';
import {
  FRUITS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  distributeFruits,
  findWinners,
  fruitTypeCount,
  settleFruit,
  type Bid,
  type Price,
} from './rules';

/** 재현 가능한 난수 (mulberry32) */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const bids = (...prices: Price[]): Bid[] => prices.map((price, i) => ({ playerId: `p${i}`, price }));

describe('fruitTypeCount', () => {
  it('규칙 표와 같다', () => {
    const table: Array<[number[], number]> = [
      [[5, 6], 3],
      [[7, 8, 9], 4],
      [[10, 11, 12], 5],
      [[13, 14, 15], 6],
      [[16, 17, 18], 7],
      [[19, 20], 8],
    ];
    for (const [players, kinds] of table) {
      for (const p of players) expect(fruitTypeCount(p)).toBe(kinds);
    }
  });

  it('범위 밖 인원은 거부한다', () => {
    expect(() => fruitTypeCount(4)).toThrow(RangeError);
    expect(() => fruitTypeCount(21)).toThrow(RangeError);
  });
});

describe('distributeFruits 과일 선택', () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
  it('과일 목록 앞에서부터 인원에 맞는 수만큼 쓴다', () => {
    expect(distributeFruits(ids(5)).fruits).toEqual(['감귤', '딸기', '바나나']);
    expect(distributeFruits(ids(7)).fruits).toEqual(['감귤', '딸기', '바나나', '사과']);
    expect(distributeFruits(ids(10)).fruits).toEqual(['감귤', '딸기', '바나나', '사과', '수박']);
    expect(distributeFruits(ids(20)).fruits).toEqual([...FRUITS]);
  });

  it('한 명 더 가지는 과일은 매번 앞쪽 과일로 고정되지 않는다', () => {
    // 7명: 칸 14개 ÷ 과일 4종 → 4·4·3·3. 4명인 과일이 시드마다 달라야 한다.
    const heavy = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const { hands } = distributeFruits(ids(7), seeded(seed));
      const counts: Record<string, number> = {};
      for (const pair of Object.values(hands)) for (const f of pair) counts[f] = (counts[f] ?? 0) + 1;
      for (const [f, c] of Object.entries(counts)) if (c === 4) heavy.add(f);
    }
    expect(heavy.size).toBe(4);
  });
});

describe('distributeFruits', () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    it(`${n}명: 서로 다른 2종류, 종류별 인원 차 최대 1`, () => {
      const ids = Array.from({ length: n }, (_, i) => `p${i}`);
      for (let seed = 1; seed <= 50; seed++) {
        const { fruits, hands } = distributeFruits(ids, seeded(seed * 100 + n));
        expect(fruits).toHaveLength(fruitTypeCount(n));
        expect(Object.keys(hands).sort()).toEqual([...ids].sort());

        const counts = new Map<string, number>(fruits.map((f) => [f, 0]));
        for (const [a, b] of Object.values(hands)) {
          expect(a).not.toBe(b);
          counts.set(a, counts.get(a)! + 1);
          counts.set(b, counts.get(b)! + 1);
        }
        expect(counts.size).toBe(fruits.length);
        const values = [...counts.values()];
        expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);
      }
    });
  }
});

describe('settleFruit 기본 모드', () => {
  it('규칙 예시: 최저가 2명이 4,000원씩', () => {
    const r = settleFruit('basic', bids(2000, 2000, 3000, 5000));
    expect(r.total).toBe(8000);
    expect(r.winners).toEqual(['p0', 'p1']);
    expect(r.payouts).toEqual({ p0: 4000, p1: 4000 });
  });

  it('나누어떨어지지 않으면 버린다', () => {
    const r = settleFruit('basic', bids(1000, 1000, 1000, 3000));
    expect(r.total).toBe(4000);
    expect(r.payouts).toEqual({ p0: 1333, p1: 1333, p2: 1333 });
  });

  it('가진 사람이 없으면 정산하지 않는다', () => {
    const r = settleFruit('basic', []);
    expect(r.winners).toEqual([]);
    expect(r.total).toBe(0);
  });
});

describe('settleFruit 라스베가스 모드', () => {
  it('규칙 예시: 겹친 2명 탈락, 3,000원이 전체 최저가 기준 8,000원 독식', () => {
    const r = settleFruit('vegas', bids(2000, 2000, 3000, 5000));
    expect(r.lowestPrice).toBe(2000);
    expect(r.winningPrice).toBe(3000);
    expect(r.payouts).toEqual({ p2: 8000 });
  });

  it('모두 겹치면 아무도 벌지 못한다', () => {
    const r = settleFruit('vegas', bids(3000, 3000, 5000, 5000));
    expect(r.winners).toEqual([]);
    expect(r.payouts).toEqual({});
  });

  it('혼자 가진 과일은 그 사람이 독식한다', () => {
    const r = settleFruit('vegas', bids(5000));
    expect(r.payouts).toEqual({ p0: 5000 });
  });
});

describe('findWinners', () => {
  it('동점이면 공동 승리', () => {
    expect(findWinners({ a: 5000, b: 8000, c: 8000 })).toEqual(['b', 'c']);
  });
});
