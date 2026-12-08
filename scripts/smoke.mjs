// 실행 중인 서버에 가짜 플레이어 여러 명을 붙여 방 만들기 → 입장 → 재접속 → 시작을 확인한다.
// 사용: node scripts/smoke.mjs [서버 주소] [인원]
import { io } from 'socket.io-client';

const url = process.argv[2] ?? 'http://localhost:3001';
const capacity = Number(process.argv[3] ?? 7);

const connect = () =>
  new Promise((resolve, reject) => {
    const s = io(url, { transports: ['websocket'], forceNew: true });
    s.latest = null;
    s.on('room:state', (v) => (s.latest = v));
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const call = (s, event, ...args) =>
  new Promise((resolve, reject) =>
    s.emit(event, ...args, (res) => (res.ok ? resolve(res) : reject(new Error(`${event}: ${res.error}`)))),
  );
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function check(cond, message) {
  if (!cond) throw new Error(`실패: ${message}`);
  console.log(`통과: ${message}`);
}

const host = await connect();
const { code } = await call(host, 'room:create', { name: '방장', mode: 'vegas', capacity });
const guests = [];
const tokens = [];
for (let i = 1; i < capacity; i++) {
  const s = await connect();
  const r = await call(s, 'room:join', { code: code.toLowerCase(), name: `손님${i}` });
  guests.push(s);
  tokens.push(r.token);
}
await wait(200);
check(host.latest.players.length === capacity, `${capacity}명 입장`);

await call(guests[0], 'room:start').then(
  () => check(false, '손님은 시작할 수 없어야 함'),
  (e) => check(e.message.includes('방장만'), '손님의 시작 거부'),
);

// 손님1 연결 끊김 → 다른 사람 화면에 끊김 표시 → 토큰으로 재접속
guests[0].disconnect();
await wait(200);
check(host.latest.players.find((p) => p.name === '손님1').connected === false, '끊김 표시');
const back = await connect();
await call(back, 'room:resume', { code, token: tokens[0] });
guests[0] = back;
await wait(200);
check(host.latest.players.find((p) => p.name === '손님1').connected === true, '재접속 후 같은 자리 복귀');

await call(host, 'room:start');
await wait(200);
const all = [host, ...guests];
check(all.every((s) => s.latest.phase === 'playing' && s.latest.round === 1), '모두 1라운드 진입');
const view = host.latest;
check(view.players.every((p) => p.fruits.length === 2 && p.fruits[0] !== p.fruits[1]), '모두 서로 다른 과일 2종류');
const counts = {};
for (const p of view.players) for (const f of p.fruits) counts[f] = (counts[f] ?? 0) + 1;
const values = Object.values(counts);
check(Math.max(...values) - Math.min(...values) <= 1, `과일별 인원 고름 ${JSON.stringify(counts)}`);
const raw = JSON.stringify(view);
check(tokens.every((t) => !raw.includes(t)), '화면 정보에 남의 토큰 없음');

// ---------- 4라운드 진행 ----------
const me = (s) => s.latest.players.find((p) => p.id === s.latest.you.id);
const prices = [1000, 2000, 3000, 4000, 5000];
const bid = async (s, i) => {
  for (const [k, fruit] of me(s).fruits.entries()) {
    await call(s, 'game:price', { fruit, price: prices[(i + k) % prices.length] });
  }
};
const confirmAll = async (s) => {
  for (const fruit of [...me(s).fruits]) await call(s, 'game:confirm', { fruit });
};

// 1라운드: 손님1 교체, 손님2 비밀, 모두 확정
{
  const g1 = me(guests[0]);
  const target = host.latest.fruits.find((f) => !g1.fruits.includes(f));
  await call(guests[0], 'game:exchange', { from: g1.fruits[0], to: target });
  await wait(100);
  check(host.latest.players.find((p) => p.name === '손님1').usedExchange, '교체 사용이 모두에게 공개');
  const secretFruit = me(guests[1]).fruits[0];
  await call(guests[1], 'game:secret', { fruit: secretFruit });
  for (const [i, s] of all.entries()) await bid(s, i);
  // 방장이 과일 하나만 확정 → 그 상태가 남에게 공개되는지
  const hostFirst = me(host).fruits[0];
  await call(host, 'game:confirm', { fruit: hostFirst });
  await wait(100);
  const hostSeen = guests[2].latest.players.find((p) => p.id === host.latest.you.id);
  check(hostSeen.decided.length === 1 && hostSeen.decided[0] === hostFirst && !hostSeen.confirmed, '과일별 확정 상태 공개');
  await call(host, 'game:confirm', { fruit: me(host).fruits[1] });
  for (const s of guests.slice(0, -1)) await confirmAll(s);
  await wait(100);
  check(host.latest.stage === 'bidding', '1명 남으면 결과로 넘어가지 않음');
  await call(host, 'game:next').then(
    () => check(false, '모두 확정 전에는 넘길 수 없어야 함'),
    () => check(true, '모두 확정 전 다음 라운드 거부'),
  );
  await confirmAll(guests[guests.length - 1]);
  await wait(200);
  check(all.every((s) => s.latest.stage === 'result'), '모두 확정 → 결과 화면');
  const r1 = host.latest.results[0];
  check(r1.fruits.find((f) => f.fruit === secretFruit).display.kind === 'secret', '비밀 건 과일은 비공개');
  check(guests[1].latest.you.usedSecret, '비밀 사용 기록');
  await call(guests[0], 'game:next').then(
    () => check(false, '손님은 넘길 수 없어야 함'),
    () => check(true, '손님의 다음 라운드 거부'),
  );
  await call(host, 'game:next');
}

// 2~4라운드: 모두 정하고 확정
for (let r = 2; r <= 4; r++) {
  await wait(100);
  check(host.latest.round === r && host.latest.stage === 'bidding', `${r}라운드 진입`);
  for (const [i, s] of all.entries()) await bid(s, i + r);
  for (const s of all) await confirmAll(s);
  await wait(100);
  await call(host, 'game:next');
}
await wait(200);
check(all.every((s) => s.latest.phase === 'ended' && s.latest.final?.length === capacity), '모두 최종 결과 수신');
const final = host.latest.final;
check(final.some((s) => s.winner), `승자 ${final.filter((s) => s.winner).map((s) => s.name).join(', ')}`);
for (const s of all) {
  const mine = final.find((f) => f.id === s.latest.you.id);
  if (mine.earnings !== s.latest.you.earnings) check(false, '최종 수익과 내 수익 일치');
}
check(true, '최종 수익과 각자 누적 수익 일치');

all.forEach((s) => s.disconnect());
console.log('스모크 시험 완료');
