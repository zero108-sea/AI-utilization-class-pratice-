import { useEffect, useRef, useState } from 'react';
import type { Ingredient } from '../../shared/types.ts';
import { IngredientShelves } from '../components/IngredientShelves.tsx';
import { LoadingStatus, RECOGNIZE_STAGES } from '../components/LoadingStatus.tsx';
import { PhotoPicker } from '../components/PhotoPicker.tsx';
import { errorMessage } from '../lib/api.ts';
import { useServices } from '../lib/context.tsx';

interface Props {
  /** null until a photo has been recognized (or the list was cleared by a new photo). */
  ingredients: Ingredient[] | null;
  onIngredientsChange: (next: Ingredient[] | null) => void;
  allergies: string[];
  onNext: () => void;
}

type Phase = 'idle' | 'loading';

export function ScanPage({ ingredients, onIngredientsChange, allergies, onNext }: Props) {
  const { api, resize } = useServices();
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const resultTitle = useRef<HTMLHeadingElement>(null);
  // Set after a successful recognition so focus (and the viewport) jumps to the shelves.
  const [focusResult, setFocusResult] = useState(false);

  useEffect(() => {
    if (!focusResult) return;
    resultTitle.current?.focus();
    setFocusResult(false);
  }, [focusResult]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function pick(next: File) {
    setFile(next);
    setError(null);
    onIngredientsChange(null);
  }

  async function runRecognize() {
    if (!file || phase === 'loading') return;
    setPhase('loading');
    setError(null);
    try {
      const result = await api.recognize(await resize(file));
      onIngredientsChange(result.ingredients);
      setFocusResult(true);
    } catch (err) {
      setError(errorMessage(err, '사진을 처리하지 못했어요. 다른 사진으로 해 보세요.'));
    } finally {
      setPhase('idle');
    }
  }

  const unsure = ingredients?.filter((i) => i.confidence === 'low').length ?? 0;

  return (
    <>
      <header className="masthead">
        <h1>오늘 냉장고에 뭐가 있지?</h1>
        <p>사진 한 장으로 재료를 찾아 드려요. 틀린 건 고치고, 빠진 건 넣으세요.</p>
      </header>

      <PhotoPicker previewUrl={previewUrl} disabled={phase === 'loading'} onPick={pick} />

      {file && ingredients === null && (
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={runRecognize} disabled={phase === 'loading'}>
            {phase === 'loading' ? '재료 찾는 중…' : '재료 인식하기'}
          </button>
        </div>
      )}
      <LoadingStatus active={phase === 'loading'} stages={RECOGNIZE_STAGES} expect="보통 5초 안팎이에요" />

      {error && (
        <div className="notice notice--error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn--quiet" onClick={runRecognize}>
            다시 시도
          </button>
        </div>
      )}

      {ingredients === null && !file && (
        <p className="hint scan__manual">
          사진이 없으면{' '}
          <button type="button" className="link" onClick={() => onIngredientsChange([])}>
            재료를 직접 넣을 수도 있어요
          </button>
          .
        </p>
      )}

      {ingredients !== null && (
        <section className="result" aria-labelledby="result-title">
          <div className="result__head">
            <h2 id="result-title" ref={resultTitle} tabIndex={-1}>
              찾은 재료 {ingredients.length}개
            </h2>
            {unsure > 0 && <p className="hint">줄무늬 라벨 {unsure}개는 AI가 헷갈린 재료예요. 눌러서 이름을 고치거나 ×로 빼 주세요.</p>}
          </div>

          {ingredients.length === 0 && (
            <p className="notice">재료가 아직 없어요. 아래에서 직접 넣거나, 선반이 잘 보이게 다시 찍어 주세요.</p>
          )}

          <IngredientShelves ingredients={ingredients} onChange={onIngredientsChange} allergies={allergies} />

          <div className="actions actions--end">
            <button type="button" className="btn btn--primary" disabled={ingredients.length === 0} onClick={onNext}>
              이 재료로 레시피 추천받기
            </button>
          </div>
        </section>
      )}
    </>
  );
}
