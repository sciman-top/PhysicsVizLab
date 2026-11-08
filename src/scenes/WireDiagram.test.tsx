import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { terminalAnchors, WireDiagram } from './WireDiagram';
import type { RheostatConnection } from '../domain/rheostat';

/**
 * The four-panel diagram used to route terminals by `label.includes()` sniffing
 * with a default fallback: A+C was drawn as a C+D short circuit and B+D as A+D.
 * These tests pin every terminal pair to its exact wire endpoints so no sniffing
 * heuristic can come back.
 */
describe('terminalAnchors', () => {
  it('maps every legal connection to its exact terminal coordinates', () => {
    const A: readonly [number, number] = [162, 70];
    const B: readonly [number, number] = [408, 70];
    const C: readonly [number, number] = [162, 22];
    const D: readonly [number, number] = [408, 22];
    const expected: Record<RheostatConnection, [readonly [number, number], readonly [number, number]]> = {
      'A+C': [A, C],
      'A+D': [A, D],
      'B+C': [B, C],
      'B+D': [B, D],
      'A+B': [A, B],
      'C+D': [C, D],
    };
    for (const [connection, [first, second]] of Object.entries(expected)) {
      const anchors = terminalAnchors(connection as RheostatConnection);
      expect([...anchors.first]).toEqual([...first]);
      expect([...anchors.second]).toEqual([...second]);
    }
  });

  it('rejects unknown terminal names instead of falling back silently', () => {
    expect(() => terminalAnchors('A+E' as RheostatConnection)).toThrow(/Unknown rheostat terminal pair/);
    expect(() => terminalAnchors('X' as RheostatConnection)).toThrow(/Unknown rheostat terminal pair/);
  });
});

describe('WireDiagram rendering', () => {
  it('draws A+C with its wire ending at C, not a C+D short circuit', () => {
    const html = renderToString(
      <WireDiagram connection="A+C" sliderP={0.72} rMaxOhm={20} />,
    );
    expect(html).toContain('data-testid="wire-A+C"');
    expect(html).toContain('有效段 AP');
    expect(html).toContain('R ≈ 14.4 Ω');
    expect(html).not.toContain('短接警示');
  });

  it('draws B+D from terminal B, not from A', () => {
    const html = renderToString(
      <WireDiagram connection="B+D" sliderP={0.4} rMaxOhm={20} />,
    );
    // Wire 1 in the two-terminal loop runs from the battery to terminal 1 = B.
    expect(html).toContain('M 36 169 H 20 V 70 H 408');
  });

  it('reports the C+D short-circuit warning only for C+D', () => {
    const cd = renderToString(<WireDiagram connection="C+D" sliderP={0.5} rMaxOhm={20} />);
    expect(cd).toContain('直通金属杆（短接警示）');
    const ab = renderToString(<WireDiagram connection="A+B" sliderP={0.5} rMaxOhm={20} />);
    expect(ab).toContain('接法 A+B · 有效段 AB · R ≈ 20.0 Ω');
    expect(ab).not.toContain('短接警示');
  });

  it('draws only the two-terminal loop in full mode (no bulb, no unmodelled divider)', () => {
    const html = renderToString(
      <WireDiagram connection="A+C" sliderP={0.5} rMaxOhm={20} />,
    );
    expect(html).toContain('data-part="circuit"');
    // A bulb whose brightness followed R would assert a series divider that
    // `calculateRheostat` never computes (it is a pure terminal-pair model).
    expect(html).not.toContain('data-part="bulb"');
    expect(html).not.toContain('bulb-glow-');
    expect(html).toContain('R ≈ 10.0 Ω');
  });

  it('labels every terminal from the one position table', () => {
    const html = renderToString(<WireDiagram connection="A+C" sliderP={0.5} rMaxOhm={20} />);
    for (const terminal of ['A', 'B', 'C', 'D']) {
      expect(html).toContain(`data-terminal="${terminal}"`);
    }
  });

  it('drops the circuit and formula in compact mode (four-panel contract)', () => {
    const html = renderToString(
      <WireDiagram connection="A+C" sliderP={0.5} rMaxOhm={20} compact />,
    );
    expect(html).toContain('data-wire-mode="compact"');
    expect(html).toContain('data-testid="active-wire-A+C"');
    expect(html).not.toContain('data-part="bulb"');
    expect(html).not.toContain('data-part="circuit"');
    // The four-panel card header already shows the resistance; no formula line.
    expect(html).not.toContain('R ≈');
  });
});
