// 게임 규칙의 순수 계산부. 서버와 시험이 함께 쓴다. 규칙 원문은 RULES.md.

export type Mode = 'basic' | 'vegas';

export const MIN_PLAYERS = 5;
export const MAX_PLAYERS = 20;
export const ROUNDS = 4;
export const PRICE_OPTIONS = [1000, 2000, 3000, 4000, 5000] as const;
export type Price = (typeof PRICE_OPTIONS)[number];

/**
 * 과일 종류. 인원에 따라 앞에서부터 필요한 수만큼 쓴다(5명이면 감귤·딸기·바나나).
 * 화면 표시 순서도 이 순서를 따른다.
 */
export const FRUITS = ['감귤', '딸기', '바나나', '사과', '수박', '참외', '키위', '포도'] as const;

export type Rng = () => number;

/** 과일 종류 수 = (인원 수 - 1) ÷ 3 의 몫 + 2 */
export function fruitTypeCount(players: number): number {
  if (!Number.isInteger(players) || players < MIN_PLAYERS || players > MAX_PLAYERS) {
    throw new RangeError(`인원 수는 ${MIN_PLAYERS}~${MAX_PLAYERS} 사이 정수여야 한다: ${players}`);
  }
  return Math.floor((players - 1) / 3) + 2;
}

export function isPrice(value: unknown): value is Price {
  return PRICE_OPTIONS.includes(value as Price);
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export interface Distribution {
  /** 이번 게임에서 쓰는 과일 이름 */
  fruits: string[];
  /** 플레이어 ID → 서로 다른 과일 2종류 */
  hands: Record<string, [string, string]>;
}

/**
 * 과일을 나눈다.
 * 칸 2N 개를 종류별로 이어 붙인 뒤 i 번째와 i+N 번째 칸을 한 사람에게 준다.
 * 한 종류의 칸 수는 ceil(2N/K) ≤ N (K ≥ 3) 이므로 두 칸이 같은 종류가 될 수 없다.
 */
export function distributeFruits(playerIds: readonly string[], rng: Rng = Math.random): Distribution {
  const n = playerIds.length;
  const k = fruitTypeCount(n);
  const fruits: string[] = FRUITS.slice(0, k);

  // 칸이 나누어떨어지지 않을 때 한 명 더 가지는 과일은 무작위로 정한다.
  const slots: string[] = [];
  const base = Math.floor((2 * n) / k);
  const extra = (2 * n) % k;
  shuffle(fruits, rng).forEach((fruit, index) => {
    const count = base + (index < extra ? 1 : 0);
    for (let c = 0; c < count; c++) slots.push(fruit);
  });

  const order = shuffle(playerIds, rng);
  const hands: Record<string, [string, string]> = {};
  order.forEach((id, i) => {
    hands[id] = [slots[i], slots[i + n]];
  });
  return { fruits, hands };
}

export interface Bid {
  playerId: string;
  price: Price;
}

export interface FruitSettlement {
  /** 그 과일을 가진 인원 */
  holders: number;
  /** 전체 최저가(탈락자 포함). 가진 사람이 없으면 null */
  lowestPrice: Price | null;
  /** 총 액수 = 전체 최저가 × 인원 */
  total: number;
  /** 돈을 받는 사람 */
  winners: string[];
  /** 낙찰자가 적은 가격. 낙찰자가 없으면 null */
  winningPrice: Price | null;
  /** 플레이어 ID → 받는 금액 */
  payouts: Record<string, number>;
}

/** 과일 하나의 정산. bids 는 그 과일을 가진 사람 전원의 가격이다. */
export function settleFruit(mode: Mode, bids: readonly Bid[]): FruitSettlement {
  const holders = bids.length;
  if (holders === 0) {
    return { holders, lowestPrice: null, total: 0, winners: [], winningPrice: null, payouts: {} };
  }
  const lowestPrice = Math.min(...bids.map((b) => b.price)) as Price;
  const total = lowestPrice * holders;

  let winners: string[];
  let winningPrice: Price | null;
  if (mode === 'basic') {
    winners = bids.filter((b) => b.price === lowestPrice).map((b) => b.playerId);
    winningPrice = lowestPrice;
  } else {
    const counts = new Map<number, number>();
    for (const b of bids) counts.set(b.price, (counts.get(b.price) ?? 0) + 1);
    const survivors = bids.filter((b) => counts.get(b.price) === 1);
    if (survivors.length === 0) {
      winners = [];
      winningPrice = null;
    } else {
      const best = survivors.reduce((a, b) => (b.price < a.price ? b : a));
      winners = [best.playerId];
      winningPrice = best.price;
    }
  }

  const payouts: Record<string, number> = {};
  if (winners.length > 0) {
    const share = Math.floor(total / winners.length);
    for (const id of winners) payouts[id] = share;
  }
  return { holders, lowestPrice, total, winners, winningPrice, payouts };
}

/** 최종 승자. 동점이면 모두 승자다. */
export function findWinners(earnings: Record<string, number>): string[] {
  const entries = Object.entries(earnings);
  if (entries.length === 0) return [];
  const best = Math.max(...entries.map(([, v]) => v));
  return entries.filter(([, v]) => v === best).map(([id]) => id);
}
