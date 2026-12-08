// 서버와 클라이언트가 주고받는 메시지 형식.
// 서버는 플레이어마다 따로 만든 RoomView 만 보낸다. 남의 비공개 정보는 담지 않는다.

import type { Mode, Price } from './rules';

export type Phase = 'lobby' | 'playing' | 'ended';
/** playing 안의 단계: 가격 정하는 중 / 라운드 결과 보는 중 */
export type Stage = 'bidding' | 'result';

export interface PublicPlayer {
  id: string;
  name: string;
  connected: boolean;
  isHost: boolean;
  /** 가진 과일 (게임 시작 전에는 빈 배열) - 공개 정보 */
  fruits: string[];
  /** 교체 사용 여부 - 공개 정보 */
  usedExchange: boolean;
  /** 이번 라운드에 확정한 과일 - 공개 정보 */
  decided: string[];
  /** 과일 2종류를 모두 확정했는지 */
  confirmed: boolean;
}

/** 과일 하나의 라운드 결과 표시값 */
export type PriceDisplay = { kind: 'price'; price: Price } | { kind: 'secret' } | { kind: 'none' };

export interface FruitResult {
  fruit: string;
  holders: number;
  display: PriceDisplay;
}

export interface RoundResult {
  round: number;
  fruits: FruitResult[];
}

export interface YouView {
  id: string;
  isHost: boolean;
  /** 이번 라운드에 고른 가격 (나만 봄) */
  prices: Record<string, Price>;
  confirmed: boolean;
  /** 이번 라운드에 비밀을 건 과일 */
  secretFruit: string | null;
  usedSecret: boolean;
  usedExchange: boolean;
  /** 누적 수익 (나만 봄) */
  earnings: number;
  /** 라운드별로 내가 받은 금액 */
  roundPayouts: number[];
}

export interface FinalStanding {
  id: string;
  name: string;
  earnings: number;
  winner: boolean;
}

export interface RoomView {
  code: string;
  mode: Mode;
  capacity: number;
  phase: Phase;
  stage: Stage;
  round: number;
  /** 이번 게임에서 쓰는 과일 */
  fruits: string[];
  players: PublicPlayer[];
  /** 지난 라운드들의 공개 결과 */
  results: RoundResult[];
  you: YouView;
  /** 게임이 끝났을 때만 채운다 */
  final: FinalStanding[] | null;
}

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface JoinResult {
  code: string;
  /** 재접속용 비밀 값. 브라우저에만 저장한다. */
  token: string;
}

type Reply<T = object> = (res: Ack<T>) => void;

export interface ClientToServer {
  'room:create': (req: { name: string; mode: Mode; capacity: number }, ack: Reply<JoinResult>) => void;
  'room:join': (req: { code: string; name: string }, ack: Reply<JoinResult>) => void;
  'room:resume': (req: { code: string; token: string }, ack: Reply<JoinResult>) => void;
  'room:leave': (ack: Reply) => void;
  'room:start': (ack: Reply) => void;
  'game:price': (req: { fruit: string; price: Price }, ack: Reply) => void;
  'game:exchange': (req: { from: string; to: string }, ack: Reply) => void;
  'game:secret': (req: { fruit: string | null }, ack: Reply) => void;
  'game:confirm': (req: { fruit: string }, ack: Reply) => void;
  /** 방장: 결과 화면에서 다음 라운드(또는 최종 결과)로 */
  'game:next': (ack: Reply) => void;
}

export interface ServerToClient {
  'room:state': (view: RoomView) => void;
}
