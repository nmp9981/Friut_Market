import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS, fruitTypeCount, type Mode, type RoomView } from '@fm/shared';
import { Final, Game, MODE_LABEL } from './Game';
import { Rules, RulesSheet } from './Rules';
import { loadSession, request, saveSession, socket } from './socket';

export function App() {
  const [view, setView] = useState<RoomView | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [resuming, setResuming] = useState(() => loadSession() !== null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const closeRules = useCallback(() => setRulesOpen(false), []);

  useEffect(() => {
    const onState = (next: RoomView) => setView(next);
    const onConnect = () => {
      setConnected(true);
      // 접속(또는 재접속)할 때마다 저장된 자리로 돌아간다.
      const session = loadSession();
      if (!session) {
        setResuming(false);
        return;
      }
      request((ack) => socket.emit('room:resume', session, ack))
        .catch(() => {
          saveSession(null);
          setView(null);
        })
        .finally(() => setResuming(false));
    };
    const onDisconnect = () => setConnected(false);

    socket.on('room:state', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('room:state', onState);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  const leave = useCallback(async () => {
    await request((ack) => socket.emit('room:leave', ack)).catch(() => undefined);
    saveSession(null);
    setView(null);
  }, []);

  return (
    <main className="app">
      <header className="top">
        <h1>과일 시장</h1>
        <div className="top-right">
          {view !== null && view.phase !== 'lobby' && (
            <button type="button" className="rules-button" onClick={() => setRulesOpen(true)}>
              규칙
            </button>
          )}
          <span className={connected ? 'dot on' : 'dot off'} title={connected ? '연결됨' : '연결 끊김'} />
        </div>
      </header>
      {rulesOpen && view !== null && <RulesSheet mode={view.mode} onClose={closeRules} />}
      {resuming ? (
        <p className="muted center">이전 방으로 돌아가는 중…</p>
      ) : view === null ? (
        <>
          <Home />
          <Rules />
        </>
      ) : view.phase === 'lobby' ? (
        <>
          <Lobby view={view} onLeave={leave} />
          <Rules collapsed />
        </>
      ) : view.phase === 'playing' ? (
        <Game view={view} />
      ) : (
        <Final view={view} onLeave={leave} />
      )}
    </main>
  );
}

function Home() {
  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [mode, setMode] = useState<Mode>('basic');
  const [capacity, setCapacity] = useState(7);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result =
        tab === 'create'
          ? await request<{ code: string; token: string }>((ack) =>
              socket.emit('room:create', { name, mode, capacity }, ack),
            )
          : await request<{ code: string; token: string }>((ack) => socket.emit('room:join', { name, code }, ack));
      saveSession({ code: result.code, token: result.token });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const capacities = Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i);

  return (
    <section className="card">
      <div className="tabs">
        <button type="button" className={tab === 'join' ? 'active' : ''} onClick={() => setTab('join')}>
          입장하기
        </button>
        <button type="button" className={tab === 'create' ? 'active' : ''} onClick={() => setTab('create')}>
          방 만들기
        </button>
      </div>

      <form onSubmit={submit} className="form">
        <label>
          이름
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} autoComplete="nickname" required />
        </label>

        {tab === 'join' ? (
          <label>
            방 코드
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={4}
              inputMode="text"
              autoCapitalize="characters"
              className="code-input"
              required
            />
          </label>
        ) : (
          <>
            <fieldset>
              <legend>모드</legend>
              <div className="segmented">
                {(Object.keys(MODE_LABEL) as Mode[]).map((m) => (
                  <button key={m} type="button" className={mode === m ? 'active' : ''} onClick={() => setMode(m)}>
                    {MODE_LABEL[m]}
                  </button>
                ))}
              </div>
              <p className="muted small">
                {mode === 'basic'
                  ? '가장 낮은 가격을 적은 사람들이 총 액수를 나눕니다.'
                  : '같은 가격끼리는 탈락하고, 남은 사람 중 가장 낮은 가격 1명이 독식합니다.'}
              </p>
            </fieldset>
            <label>
              인원
              <select value={capacity} onChange={(e) => setCapacity(Number(e.target.value))}>
                {capacities.map((n) => (
                  <option key={n} value={n}>
                    {n}명 (과일 {fruitTypeCount(n)}종류)
                  </option>
                ))}
              </select>
            </label>
          </>
        )}

        {error && <p className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>
          {tab === 'create' ? '방 만들기' : '입장하기'}
        </button>
      </form>
    </section>
  );
}

function Lobby({ view, onLeave }: { view: RoomView; onLeave: () => void }) {
  const [error, setError] = useState('');
  const full = view.players.length === view.capacity;

  const start = () => {
    setError('');
    request((ack) => socket.emit('room:start', ack)).catch((err: Error) => setError(err.message));
  };

  return (
    <section className="card">
      <p className="muted center">방 코드</p>
      <p className="room-code">{view.code}</p>
      <p className="center">
        {MODE_LABEL[view.mode]} 모드 · {view.players.length}/{view.capacity}명
      </p>

      <ul className="players">
        {view.players.map((p) => (
          <li key={p.id} className={p.connected ? '' : 'offline'}>
            <span>
              {p.name}
              {p.id === view.you.id && <em> (나)</em>}
            </span>
            <span className="badges">
              {p.isHost && <span className="badge">방장</span>}
              {!p.connected && <span className="badge gray">끊김</span>}
            </span>
          </li>
        ))}
      </ul>

      {error && <p className="error">{error}</p>}
      {view.you.isHost ? (
        <button type="button" className="primary" disabled={!full} onClick={start}>
          {full ? '게임 시작' : `${view.capacity - view.players.length}명 더 기다리는 중`}
        </button>
      ) : (
        <p className="muted center">방장이 시작하기를 기다리는 중</p>
      )}
      <button type="button" className="ghost" onClick={onLeave}>
        방 나가기
      </button>
    </section>
  );
}
