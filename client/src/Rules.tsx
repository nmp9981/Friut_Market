// 참가자용 게임 설명. 규칙 원문은 RULES.md 이고, 이 화면은 그것을 쉽게 줄인 것이다.

import { useEffect } from 'react';
import { FRUITS, MAX_PLAYERS, MIN_PLAYERS, PRICE_OPTIONS, ROUNDS, fruitTypeCount, type Mode } from '@fm/shared';
import { FruitIcon } from './Fruit';

const won = (amount: number) => `${amount.toLocaleString('ko-KR')}원`;

/** 인원 구간별 과일 종류 수 (5~6, 7~9, ...) */
function playerBands(): Array<{ from: number; to: number; kinds: number }> {
  const bands: Array<{ from: number; to: number; kinds: number }> = [];
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    const kinds = fruitTypeCount(n);
    const last = bands[bands.length - 1];
    if (last && last.kinds === kinds) last.to = n;
    else bands.push({ from: n, to: n, kinds });
  }
  return bands;
}

/** 첫 화면·대기실용: 카드 안에 접었다 펼 수 있게 */
export function Rules({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <section className="card rules">
      <details open={!collapsed}>
        <summary>
          <h2>게임 방법</h2>
        </summary>
        <RulesBody />
      </details>
    </section>
  );
}

/** 게임 중 규칙 창: 화면 전체를 덮고, 지금 방의 모드를 표시한다 */
export function RulesSheet({ mode, onClose }: { mode: Mode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label="게임 방법">
      <div className="sheet-head">
        <h2>게임 방법</h2>
        <button type="button" className="sheet-close" onClick={onClose}>
          닫기
        </button>
      </div>
      <div className="sheet-body rules">
        <RulesBody mode={mode} />
      </div>
    </div>
  );
}

function RulesBody({ mode }: { mode?: Mode }) {
  const current = (m: Mode) => (mode === m ? <span className="badge">이번 게임</span> : null);
  return (
    <>
        <p className="lead">
          과일을 파는 상인이 되어 {ROUNDS}라운드 동안 판매가를 정합니다. <strong>돈을 가장 많이 번 사람</strong>이
          이깁니다. 동점이면 공동 승리입니다.
        </p>

        <h3>준비</h3>
        <ul>
          <li>
            {MIN_PLAYERS}~{MAX_PLAYERS}명이 각자 휴대폰으로 접속합니다. 방장이 방을 만들고, 나머지는 방 코드로
            들어옵니다.
          </li>
          <li>각자 서로 다른 과일 2종류를 받습니다. 받은 과일은 게임이 끝날 때까지 그대로입니다.</li>
          <li>인원이 많을수록 과일 종류가 늘어나며, 아래 순서대로 앞에서부터 씁니다.</li>
        </ul>
        <div className="fruit-order">
          {FRUITS.map((f, i) => (
            <span key={f} className="fruit-order-item">
              <FruitIcon fruit={f} size={34} />
              <span>{f}</span>
              <span className="muted small">{i + 1}</span>
            </span>
          ))}
        </div>
        <table className="rules-table">
          <tbody>
            <tr>
              <th>인원</th>
              {playerBands().map((b) => (
                <td key={b.from}>
                  {b.from}~{b.to}
                </td>
              ))}
            </tr>
            <tr>
              <th>과일</th>
              {playerBands().map((b) => (
                <td key={b.from}>{b.kinds}종</td>
              ))}
            </tr>
          </tbody>
        </table>

        <h3>한 라운드</h3>
        <ol>
          <li>
            내 과일 2종류의 판매가를 {PRICE_OPTIONS.map((p) => `${p / 1000}천`).join(' · ')}원 중에서 고릅니다.
          </li>
          <li>
            과일마다 <strong>확정</strong>을 누릅니다. 확정한 가격은 바꿀 수 없습니다.
          </li>
          <li>누가 어느 과일을 확정했는지는 모두에게 보이지만, 가격은 본인만 봅니다.</li>
          <li>모든 사람이 모든 과일을 확정해야 결과가 나옵니다. 방장이 다음 라운드로 넘깁니다.</li>
        </ol>

        <h3>돈 버는 법</h3>
        <p>
          과일마다 <strong>총 액수 = 가장 낮은 가격 × 그 과일을 가진 인원</strong>입니다. 누가 가져가는지는 모드에
          따라 다릅니다.
        </p>
        <div className="modes">
          <div className={mode === 'basic' ? 'current' : ''}>
            <h4>기본 모드 {current('basic')}</h4>
            <p>가장 낮은 가격을 적은 사람들이 총 액수를 똑같이 나눕니다.</p>
          </div>
          <div className={mode === 'vegas' ? 'current' : ''}>
            <h4>라스베가스 모드 {current('vegas')}</h4>
            <p>
              같은 가격을 적은 사람은 모두 탈락합니다. 남은 사람 중 가장 낮은 가격을 적은 1명이 총 액수를 모두
              가져갑니다. 남은 사람이 없으면 아무도 못 법니다.
            </p>
          </div>
        </div>
        <div className="example">
          <div className="example-title">
            <FruitIcon fruit="사과" size={22} /> 예시: 사과를 가진 4명이 2천 · 2천 · 3천 · 5천을 적으면
          </div>
          <ul>
            <li>총 액수는 {won(2000)} × 4명 = {won(8000)}</li>
            <li>기본 모드: 2천을 적은 2명이 {won(4000)}씩</li>
            <li>라스베가스 모드: 2천을 적은 2명은 탈락, 3천을 적은 1명이 {won(8000)}</li>
          </ul>
        </div>

        <h3>특수 능력 (게임 전체에서 각 1번)</h3>
        <dl className="abilities">
          <dt>교체</dt>
          <dd>
            아직 확정하지 않은 내 과일 하나를 내가 갖지 않은 과일로 바꿉니다. 바꾼 과일은 끝까지 유지되고, 교체했다는
            사실은 모두에게 공개됩니다.
          </dd>
          <dt>비밀</dt>
          <dd>
            그 라운드에 내 과일 하나를 골라 겁니다. 그 과일의 낙찰가가 결과 화면에서 「비공개」로 나옵니다. 비밀을
            썼다는 사실은 공개되지 않습니다.
          </dd>
        </dl>

        <h3>결과 화면</h3>
        <ul>
          <li>과일마다 낙찰가를 보여 줍니다. 라스베가스 모드는 낙찰자가 적은 가격입니다.</li>
          <li>낙찰자가 없으면 「낙찰 없음」, 누군가 비밀을 걸었으면 「비공개」입니다.</li>
          <li>낙찰자 이름과 각자의 수익은 공개되지 않고, 내 수익만 보입니다. 최종 결과에서 모두 공개됩니다.</li>
        </ul>

        <h3>대화</h3>
        <p>
          앱에는 채팅이 없습니다. 같은 공간에서 <strong>말로 자유롭게</strong> 협상하고 약속하세요. 약속을 지킬지는
          각자의 선택입니다.
        </p>
    </>
  );
}
