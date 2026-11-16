import { describe, expect, it } from 'vitest';
import { slideDaTecla } from './navegacao';

describe('teclas da apresentação', () => {
  it('avança e volta pelas setas, Page Up/Down e espaço', () => {
    expect(slideDaTecla('ArrowRight', false, 2, 8)).toBe(3);
    expect(slideDaTecla('PageDown', false, 2, 8)).toBe(3);
    expect(slideDaTecla(' ', false, 2, 8)).toBe(3);
    expect(slideDaTecla('ArrowLeft', false, 2, 8)).toBe(1);
    expect(slideDaTecla(' ', true, 2, 8)).toBe(1);
  });

  it('não passa do primeiro nem do último e vai às pontas com Home e End', () => {
    expect(slideDaTecla('ArrowLeft', false, 0, 8)).toBe(0);
    expect(slideDaTecla('ArrowRight', false, 7, 8)).toBe(7);
    expect(slideDaTecla('Home', false, 5, 8)).toBe(0);
    expect(slideDaTecla('End', false, 1, 8)).toBe(7);
  });

  it('ignora as outras teclas', () => {
    expect(slideDaTecla('a', false, 3, 8)).toBeNull();
    expect(slideDaTecla('Enter', false, 3, 8)).toBeNull();
  });
});
