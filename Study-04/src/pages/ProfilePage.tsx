import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { DIETS, SKILLS, type Diet, type Profile, type ProfileInput, type Skill } from '../../shared/types.ts';
import { ApiClientError, errorMessage } from '../lib/api.ts';
import { DIET_LABEL, SKILL_LABEL } from '../lib/labels.ts';

interface Props {
  /** Profile to edit, or null to create a new one. */
  profile: Profile | null;
  welcome?: boolean;
  /** Shown above the form, e.g. "save this recipe after creating a profile". */
  reason?: string;
  onSubmit: (input: ProfileInput) => Promise<void>;
  onSkip?: () => void;
  onDelete?: () => Promise<void>;
}

const splitList = (text: string) =>
  [...new Set(text.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean))];

export function ProfilePage({ profile, welcome, reason, onSubmit, onSkip, onDelete }: Props) {
  const [nickname, setNickname] = useState(profile?.nickname ?? '');
  const [allergies, setAllergies] = useState(profile?.allergies.join(', ') ?? '');
  const [dislikes, setDislikes] = useState(profile?.dislikes.join(', ') ?? '');
  const [diet, setDiet] = useState<Diet>(profile?.diet ?? 'none');
  const [skill, setSkill] = useState<Skill>(profile?.skill ?? 'beginner');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = nickname.trim();
    if ([...name].length < 2 || [...name].length > 12) {
      setFields({ nickname: '닉네임은 2~12자로 써 주세요.' });
      return;
    }
    setBusy(true);
    setFields({});
    setError(null);
    try {
      await onSubmit({ nickname: name, allergies: splitList(allergies), dislikes: splitList(dislikes), diet, skill });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'VALIDATION_ERROR') setFields(err.fields);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="masthead">
        <h1>{profile ? '프로필 고치기' : welcome ? '처음 오셨네요' : '새 프로필'}</h1>
        <p>
          {reason ??
            (profile
              ? '알레르기와 식단은 레시피 추천에 바로 반영돼요.'
              : '닉네임만 있으면 돼요. 알레르기와 식단을 적어 두면 레시피 추천에 반영하고, 마음에 드는 레시피를 저장할 수 있어요.')}
        </p>
      </header>

      <form className="profile" onSubmit={submit} noValidate>
        <Field label="닉네임 (2~12자)" error={fields.nickname}>
          {(props) => <input {...props} value={nickname} maxLength={12} onChange={(e) => setNickname(e.target.value)} />}
        </Field>

        <Field label="알레르기 재료 (쉼표로 구분)" hint="이 재료가 들어간 레시피는 추천하지 않아요." error={fields.allergies}>
          {(props) => <input {...props} value={allergies} onChange={(e) => setAllergies(e.target.value)} placeholder="예: 땅콩, 새우" />}
        </Field>

        <fieldset className="choice">
          <legend>식단</legend>
          <div className="choice__options">
            {DIETS.map((d) => (
              <label key={d} className={`chip${diet === d ? ' chip--on' : ''}`}>
                <input type="radio" name="diet" checked={diet === d} onChange={() => setDiet(d)} />
                {DIET_LABEL[d]}
              </label>
            ))}
          </div>
        </fieldset>

        <Field label="싫어하는 재료 (쉼표로 구분)" error={fields.dislikes}>
          {(props) => <input {...props} value={dislikes} onChange={(e) => setDislikes(e.target.value)} placeholder="예: 오이, 고수" />}
        </Field>

        <fieldset className="choice">
          <legend>요리 실력</legend>
          <div className="choice__options">
            {SKILLS.map((s) => (
              <label key={s} className={`chip${skill === s ? ' chip--on' : ''}`}>
                <input type="radio" name="skill" checked={skill === s} onChange={() => setSkill(s)} />
                {SKILL_LABEL[s]}
              </label>
            ))}
          </div>
        </fieldset>

        {error && (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        )}

        <div className="actions">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {profile ? '프로필 저장' : '프로필 만들기'}
          </button>
          {onSkip && (
            <button type="button" className="btn btn--quiet" onClick={onSkip}>
              나중에 하기
            </button>
          )}
          {done && profile && (
            <p className="hint" role="status">
              프로필을 저장했어요.
            </p>
          )}
        </div>
      </form>

      {profile && onDelete && (
        <section className="danger">
          {confirming ? (
            <div className="notice notice--error">
              <p>{profile.nickname} 프로필을 지울까요? 저장한 레시피도 모두 지워지고 되돌릴 수 없어요.</p>
              <div className="actions">
                <button type="button" className="btn btn--danger" onClick={() => onDelete().catch((err) => setError(errorMessage(err)))}>
                  프로필 지우기
                </button>
                <button type="button" className="btn btn--quiet" onClick={() => setConfirming(false)}>
                  취소
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn--quiet" onClick={() => setConfirming(true)}>
              프로필 지우기
            </button>
          )}
        </section>
      )}
    </>
  );
}

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => ReactNode;
}

/** Label + control + hint/error, with the hint and error linked by aria-describedby. */
function Field({ label, hint, error, children }: FieldProps) {
  const id = useId();
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="add__field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': described })}
      {hint && (
        <small id={`${id}-hint`} className="hint">
          {hint}
        </small>
      )}
      {error && (
        <small id={`${id}-error`} className="field-error">
          {error}
        </small>
      )}
    </div>
  );
}
