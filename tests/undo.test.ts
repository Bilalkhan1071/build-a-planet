import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/sim/climate';
import { Planet } from '../src/sim/planet';
import { N, use, inland } from './helpers';

describe('undo', () => {
  const work = (p: Planet) => { const at = inland(p); (['raise', 'water', 'carve', 'heat', 'smooth', 'cool', 'water'] as const).forEach((t, i) => { use(p, t, 30, { ...at, radius: 0.1 + i * 0.02 }); }); };
  it('returns exactly to the start, and forward again', () => {
    const p = new Planet(5, N), start = p.checksum();
    work(p);
    const end = p.checksum();
    let steps = 0;
    while (p.undo()) { steps++; p.settle(0.05); }
    expect(steps).toBe(7);
    expect(p.checksum()).toBe(start);
    while (p.redo()) p.settle(0.05);
    expect(p.checksum()).toBe(end);
  });
  it('covers the dials, one drag at a time', () => {
    const p = new Planet(5, N), start = p.checksum();
    p.begin('dials');
    for (const sun of [1.1, 1.2, 1.3]) p.setGlobals({ ...DEFAULTS, sun });
    p.end();
    const q = new Planet(5, N); q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
    p.undo();
    expect(p.checksum()).toBe(start);
    p.redo();
    expect(p.globals.sun).toBe(1.3);
  });
  it('forgets the redo branch after a new stroke', () => {
    const p = new Planet(5, N);
    work(p); p.undo();
    use(p, 'raise', 3);
    expect(p.canRedo).toBe(false);
  });
  it('keeps every stroke in the log, even those too old to undo', () => {
    const p = new Planet(5, N), q = new Planet(5, N);
    for (let i = 0; i < 95; i++) use(p, 'raise', 1);
    expect(p.strokes.length).toBe(95);
    q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
  });
  it('can rebuild the planet from its seed and strokes', () => {
    const p = new Planet(5, N), q = new Planet(5, N);
    work(p); p.undo();
    q.replay(p.strokes);
    expect(q.checksum()).toBe(p.checksum());
  });
});
