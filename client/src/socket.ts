import { io, type Socket } from 'socket.io-client';
import type { Ack, ClientToServer, ServerToClient } from '@fm/shared';

export type GameSocket = Socket<ServerToClient, ClientToServer>;

/** 같은 주소의 서버에 붙는다(개발 중에는 Vite 프록시가 넘겨 준다). */
export const socket: GameSocket = io({ autoConnect: true });

const SESSION_KEY = 'fruit-market:session';

export interface Session {
  code: string;
  token: string;
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(session: Session | null): void {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  else localStorage.removeItem(SESSION_KEY);
}

/** ack 콜백을 Promise 로 바꾼다. 실패하면 서버가 준 문장을 담아 던진다. */
export function request<T extends object>(
  send: (ack: (res: Ack<T>) => void) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    send((res) => (res.ok ? resolve(res) : reject(new Error(res.error))));
  });
}
