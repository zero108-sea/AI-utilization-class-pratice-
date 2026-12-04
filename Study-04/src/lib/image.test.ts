import { describe, expect, it } from 'vitest';
import { checkImageFile } from './image.ts';

const file = (type: string, size = 10) => new File([new Uint8Array(size)], 'f', { type });

describe('checkImageFile', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'])('accepts %s', (type) => {
    expect(checkImageFile(file(type))).toBeNull();
  });

  it('rejects other types', () => {
    expect(checkImageFile(file('image/heic'))).toMatch(/JPEG, PNG, WEBP/);
  });

  it('rejects files over 10MB', () => {
    expect(checkImageFile(file('image/jpeg', 10 * 1024 * 1024 + 1))).toMatch(/10MB/);
  });
});
