import { useEffect, useState } from 'react';

export interface Stage {
  /** Seconds after start when this message takes over. */
  after: number;
  text: string;
}

interface Props {
  active: boolean;
  /** Ordered by `after`, the first one should start at 0. */
  stages: readonly Stage[];
  /** How long it usually takes, e.g. "보통 5초 안팎이에요." */
  expect: string;
}

/**
 * Progress for slow AI calls: a staged message (announced politely), the usual wait,
 * and a ticking second counter that screen readers skip so they aren't spammed.
 * The live region stays mounted so the first message is announced reliably.
 */
export function LoadingStatus({ active, stages, expect }: Props) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!active) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [active]);

  const stage = [...stages].reverse().find((s) => elapsed >= s.after) ?? stages[0];

  return (
    <div className={`loading${active ? ' loading--on' : ''}`}>
      <p className="loading__text" role="status">
        {active ? stage.text : ''}
      </p>
      {active && (
        <>
          <div className="loading__light" aria-hidden="true" />
          <p className="hint loading__meta" aria-hidden="true">
            {expect} · {elapsed}초째
          </p>
        </>
      )}
    </div>
  );
}

export const RECOGNIZE_STAGES: readonly Stage[] = [
  { after: 0, text: '사진 속 냉장고를 살펴보고 있어요.' },
  { after: 4, text: '찾은 재료를 선반별로 나누고 있어요.' },
  { after: 15, text: '평소보다 오래 걸려요. 조금만 기다려 주세요.' },
];

export const RECIPE_STAGES: readonly Stage[] = [
  { after: 0, text: '재료 조합을 살펴보고 있어요.' },
  { after: 6, text: '조건에 맞는 레시피를 고르고 있어요.' },
  { after: 18, text: '만드는 순서를 꼼꼼히 적고 있어요.' },
  { after: 40, text: '평소보다 오래 걸려요. 조금만 더 기다려 주세요.' },
];
