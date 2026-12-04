import { useId, useRef, useState, type DragEvent } from 'react';
import { checkImageFile } from '../lib/image.ts';

interface Props {
  previewUrl: string | null;
  disabled: boolean;
  onPick: (file: File) => void;
}

export function PhotoPicker({ previewUrl, disabled, onPick }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function take(file: File | undefined) {
    if (!file) return;
    const issue = checkImageFile(file);
    setProblem(issue);
    if (!issue) onPick(file);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (!disabled) take(e.dataTransfer.files[0]);
  }

  return (
    <div className="picker">
      <label
        htmlFor={inputId}
        className={`door${dragging ? ' door--drag' : ''}${previewUrl ? ' door--filled' : ''}${disabled ? ' door--disabled' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {previewUrl ? (
          <img src={previewUrl} alt="올린 냉장고 사진" className="door__photo" />
        ) : (
          <span className="door__empty">
            <span className="door__handle" aria-hidden="true" />
            <strong>냉장고 문을 열고 한 장 찍어 주세요</strong>
            <span>사진을 끌어다 놓거나 눌러서 고르세요. JPEG·PNG·WEBP, 10MB까지.</span>
          </span>
        )}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        className="visually-hidden"
        disabled={disabled}
        onChange={(e) => {
          take(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {previewUrl && !disabled && (
        <button type="button" className="btn btn--quiet" onClick={() => inputRef.current?.click()}>
          다른 사진 고르기
        </button>
      )}
      {problem && (
        <p className="notice notice--error" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
