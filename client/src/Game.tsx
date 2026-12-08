import { useState } from 'react';
import { PRICE_OPTIONS, ROUNDS, type Mode, type Price, type PriceDisplay, type RoomView, type RoundResult } from '@fm/shared';
import { FruitIcon, FruitLabel } from './Fruit';
import { request, socket } from './socket';

export const MODE_LABEL: Record<Mode, string> = { basic: '기본', vegas: '라스베가스' };

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;

function displayText(d: PriceDisplay): string {
  if (d.kind === 'price') return won(d.price);
  if (d.kind === 'secret') return '비공개';
  return '낙찰 없음';
}

/** 서버 요청 하나를 보내고 실패하면 오류 문장을 보여 준다. */
function useAction() {
  const [error, setError] = useState('');
  const run = (send: Parameters<typeof request>[0]) => {
    setError('');
    request(send).catch((err: Error) => setError(err.message));
  };
  return { error, run };
}

export function Game({ view }: { view: RoomView }) {
  const { you } = view;
  const confirmedCount = view.players.filter((p) => p.confirmed).length;

  return (
    <>
      <section className="status">
        <div>
          <strong>
            {view.round}/{ROUNDS} 라운드
          </strong>
          <span className="muted"> · {MODE_LABEL[view.mode]}</span>
        </div>
        <div className="earnings">
          내 수익 <strong>{won(you.earnings)}</strong>
        </div>
      </section>

      {view.stage === 'bidding' ? <Bidding view={view} /> : <RoundResultCard view={view} />}

      <section className="card">
        <h2>
          참가자{' '}
          {view.stage === 'bidding' && (
            <span className="muted small">
              모두 확정 {confirmedCount}/{view.players.length}
            </span>
          )}
        </h2>
        <ul className="players">
          {view.players.map((p) => (
            <li key={p.id} className={p.connected ? '' : 'offline'}>
              <span>
                {p.name}
                {p.id === you.id && <em> (나)</em>}
              </span>
              <span className="badges">
                {p.fruits.map((f) => {
                  const done = view.stage === 'bidding' && p.decided.includes(f);
                  return (
                    <span key={f} className={done ? 'chip done' : 'chip'} title={done ? `${f} 확정함` : `${f} 결정 중`}>
                      <FruitIcon fruit={f} size={18} />
                      {f}
                      {done && ' ✓'}
                    </span>
                  );
                })}
                {p.usedExchange && <span className="badge">교체함</span>}
                {!p.connected && <span className="badge gray">끊김</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      {view.results.length > 0 && <History results={view.results} payouts={you.roundPayouts} />}
    </>
  );
}

function Bidding({ view }: { view: RoomView }) {
  const { you } = view;
  const me = view.players.find((p) => p.id === you.id)!;
  const { error, run } = useAction();
  const holders = (fruit: string) => view.players.filter((p) => p.fruits.includes(fruit)).length;
  const open = me.fruits.filter((f) => !me.decided.includes(f));
  const waiting = view.players.filter((p) => !p.confirmed).length;

  const confirm = (fruit: string) => {
    const price = you.prices[fruit];
    if (price === undefined) return;
    const secret = you.secretFruit === fruit ? ' (비밀 적용)' : '';
    if (window.confirm(`${fruit}을(를) ${won(price)}${secret}으로 확정할까요? 확정한 뒤에는 바꿀 수 없습니다.`)) {
      run((ack) => socket.emit('game:confirm', { fruit }, ack));
    }
  };

  return (
    <section className="card">
      {you.confirmed ? (
        <p className="center">
          모든 과일을 확정했습니다.
          <br />
          <span className="muted small">{waiting}명이 아직 결정 중입니다. 모두 확정해야 결과가 나옵니다.</span>
        </p>
      ) : (
        <h2>판매가 정하기</h2>
      )}

      {me.fruits.map((fruit) => {
        const done = me.decided.includes(fruit);
        const price = you.prices[fruit];
        return (
          <div key={fruit} className={done ? 'fruit-row done' : 'fruit-row'}>
            <div className="fruit-head">
              <FruitIcon fruit={fruit} size={52} />
              <span className="fruit-name">{fruit}</span>
              <span className="muted small">{holders(fruit)}명이 가짐</span>
              {you.secretFruit === fruit && <span className="badge dark">비밀</span>}
              {done && <span className="badge">확정</span>}
            </div>
            <div className="prices">
              {PRICE_OPTIONS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={price === option ? 'price active' : 'price'}
                  disabled={done}
                  onClick={() => run((ack) => socket.emit('game:price', { fruit, price: option as Price }, ack))}
                >
                  {option / 1000}천
                </button>
              ))}
            </div>
            {!done && (
              <button type="button" className="primary" disabled={price === undefined} onClick={() => confirm(fruit)}>
                {price === undefined ? '가격을 골라 주세요' : `${fruit} ${won(price)} 확정`}
              </button>
            )}
          </div>
        );
      })}

      {open.length > 0 && (
        <>
          <SecretControl view={view} open={open} onRun={run} />
          <ExchangeControl view={view} open={open} mine={me.fruits} onRun={run} />
        </>
      )}

      {error && <p className="error">{error}</p>}
    </section>
  );
}

type Run = ReturnType<typeof useAction>['run'];

function SecretControl({ view, open, onRun }: { view: RoomView; open: string[]; onRun: Run }) {
  const { you } = view;
  if (you.usedSecret) return <p className="muted small">비밀은 이미 썼습니다.</p>;
  // 비밀을 건 과일을 확정했으면 고정된다
  if (you.secretFruit !== null && !open.includes(you.secretFruit)) {
    return <p className="muted small">비밀을 {you.secretFruit}에 걸고 확정했습니다.</p>;
  }
  const set = (fruit: string | null) => onRun((ack) => socket.emit('game:secret', { fruit }, ack));
  return (
    <div className="ability">
      <div className="ability-title">
        비밀 <span className="muted small">게임 전체 1번 · 고른 과일의 낙찰가를 비공개로</span>
      </div>
      <div className="pick-grid three">
        <button type="button" className={you.secretFruit === null ? 'pick active' : 'pick'} onClick={() => set(null)}>
          <span className="pick-none" aria-hidden="true">
            ✕
          </span>
          <span>안 씀</span>
        </button>
        {open.map((f) => (
          <button
            key={f}
            type="button"
            className={you.secretFruit === f ? 'pick active secret' : 'pick'}
            onClick={() => set(f)}
          >
            <FruitIcon fruit={f} size={48} />
            <span>{f}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ExchangeControl({ view, open, mine, onRun }: { view: RoomView; open: string[]; mine: string[]; onRun: Run }) {
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  if (view.you.usedExchange) return <p className="muted small">교체는 이미 썼습니다.</p>;
  const options = view.fruits.filter((f) => !mine.includes(f));
  const fromValue = from !== null && open.includes(from) ? from : open[0];
  const toValue = to !== null && options.includes(to) ? to : null;

  const exchange = () => {
    if (!toValue) return;
    if (window.confirm(`${fromValue}을(를) ${toValue}(으)로 바꿀까요? 교체는 게임 전체에서 1번뿐이고 모두에게 공개됩니다.`)) {
      onRun((ack) => socket.emit('game:exchange', { from: fromValue, to: toValue }, ack));
      setTo(null);
    }
  };

  return (
    <div className="ability">
      <div className="ability-title">
        교체 <span className="muted small">게임 전체 1번 · 확정 전 과일만 · 모두에게 공개</span>
      </div>
      <div className="pick-row">
        <span className="pick-label">내줄 과일</span>
        <div className="pick-grid">
          {open.map((f) => (
            <button key={f} type="button" className={f === fromValue ? 'pick active' : 'pick'} onClick={() => setFrom(f)}>
              <FruitIcon fruit={f} size={34} />
              <span>{f}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="pick-row">
        <span className="pick-label">받을 과일</span>
        <div className="pick-grid">
          {options.map((f) => (
            <button key={f} type="button" className={f === toValue ? 'pick active' : 'pick'} onClick={() => setTo(f)}>
              <FruitIcon fruit={f} size={34} />
              <span>{f}</span>
            </button>
          ))}
        </div>
      </div>
      <button type="button" className="exchange-go" disabled={!toValue} onClick={exchange}>
        {toValue ? `${fromValue} → ${toValue} 교체하기` : '받을 과일을 골라 주세요'}
      </button>
    </div>
  );
}

function RoundResultCard({ view }: { view: RoomView }) {
  const { error, run } = useAction();
  const result = view.results[view.results.length - 1];
  const payout = view.you.roundPayouts[view.you.roundPayouts.length - 1] ?? 0;
  const last = view.round >= ROUNDS;

  return (
    <section className="card">
      <h2 className="center">{view.round}라운드 결과</h2>
      <ResultTable result={result} />
      <p className="center payout">
        이번 라운드 내 수익 <strong>{won(payout)}</strong>
      </p>
      {error && <p className="error">{error}</p>}
      {view.you.isHost ? (
        <button type="button" className="primary" onClick={() => run((ack) => socket.emit('game:next', ack))}>
          {last ? '최종 결과 보기' : '다음 라운드'}
        </button>
      ) : (
        <p className="muted center small">방장이 다음으로 넘기기를 기다리는 중</p>
      )}
    </section>
  );
}

function ResultTable({ result }: { result: RoundResult }) {
  return (
    <table className="results">
      <thead>
        <tr>
          <th>과일</th>
          <th>인원</th>
          <th>낙찰가</th>
        </tr>
      </thead>
      <tbody>
        {result.fruits.map((f) => (
          <tr key={f.fruit}>
            <td>
              <FruitLabel fruit={f.fruit} size={28} />
            </td>
            <td>{f.holders}명</td>
            <td className={f.display.kind === 'price' ? 'strong' : 'muted'}>{displayText(f.display)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function History({ results, payouts }: { results: RoundResult[]; payouts: number[] }) {
  return (
    <section className="card">
      <h2>지난 라운드</h2>
      {[...results].reverse().map((r) => (
        <details key={r.round}>
          <summary>
            {r.round}라운드 <span className="muted small">내 수익 {won(payouts[r.round - 1] ?? 0)}</span>
          </summary>
          <ResultTable result={r} />
        </details>
      ))}
    </section>
  );
}

export function Final({ view, onLeave }: { view: RoomView; onLeave: () => void }) {
  const standings = view.final ?? [];
  const winners = standings.filter((s) => s.winner);
  return (
    <section className="card">
      <h2 className="center">최종 결과</h2>
      <p className="center winner">
        {winners.length > 1 ? '공동 승리' : '승리'}: {winners.map((w) => w.name).join(', ')}
      </p>
      <ol className="standings">
        {standings.map((s) => (
          <li key={s.id} className={s.winner ? 'win' : ''}>
            <span>
              {s.name}
              {s.id === view.you.id && <em> (나)</em>}
            </span>
            <strong>{won(s.earnings)}</strong>
          </li>
        ))}
      </ol>
      <History results={view.results} payouts={view.you.roundPayouts} />
      <button type="button" className="ghost" onClick={onLeave}>
        처음으로
      </button>
    </section>
  );
}
