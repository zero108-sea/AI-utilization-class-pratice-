// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LoadingStatus, RECIPE_STAGES } from './LoadingStatus.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('LoadingStatus', () => {
  it('moves through stages as time passes and counts seconds outside the live region', () => {
    vi.useFakeTimers();
    render(<LoadingStatus active stages={RECIPE_STAGES} expect="보통 15초쯤 걸려요" />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('재료 조합을 살펴보고 있어요.');
    expect(screen.getByText('보통 15초쯤 걸려요 · 0초째')).toHaveAttribute('aria-hidden', 'true');

    act(() => vi.advanceTimersByTime(7000));
    expect(status).toHaveTextContent('조건에 맞는 레시피를 고르고 있어요.');
    expect(screen.getByText('보통 15초쯤 걸려요 · 7초째')).toBeInTheDocument();

    act(() => vi.advanceTimersByTime(40000));
    expect(status).toHaveTextContent('평소보다 오래 걸려요');
  });

  it('keeps an empty live region mounted while idle', () => {
    render(<LoadingStatus active={false} stages={RECIPE_STAGES} expect="x" />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});
