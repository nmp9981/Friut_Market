// 화면 확인용 가짜 참가자. 방에 들어가서 매 라운드 무작위 가격을 고르고 확정한다.
// 사용: node scripts/bots.mjs <방 코드> [봇 수] [서버 주소]
import { io } from 'socket.io-client';

const code = process.argv[2];
const count = Number(process.argv[3] ?? 4);
const url = process.argv[4] ?? 'http://localhost:3001';
if (!code) {
  console.error('사용: node scripts/bots.mjs <방 코드> [봇 수] [서버 주소]');
  process.exit(1);
}

const PRICES = [1000, 2000, 3000, 4000, 5000];
const pick = () => PRICES[Math.floor(Math.random() * PRICES.length)];
const emit = (s, event, ...args) =>
  new Promise((resolve) => s.emit(event, ...args, (res) => resolve(res)));

for (let i = 1; i <= count; i++) {
  const s = io(url, { transports: ['websocket'], forceNew: true });
  let handledRound = 0;
  s.on('room:state', async (view) => {
    if (view.phase !== 'playing' || view.stage !== 'bidding' || view.you.confirmed) return;
    if (handledRound === view.round) return;
    handledRound = view.round;
    const mine = view.players.find((p) => p.id === view.you.id);
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 1200));
    for (const fruit of mine.fruits) {
      await emit(s, 'game:price', { fruit, price: pick() });
      await new Promise((r) => setTimeout(r, 200 + Math.random() * 800));
      await emit(s, 'game:confirm', { fruit });
    }
  });
  s.on('connect', async () => {
    const res = await emit(s, 'room:join', { code, name: `봇${i}` });
    console.log(res.ok ? `봇${i} 입장` : `봇${i} 실패: ${res.error}`);
  });
}
