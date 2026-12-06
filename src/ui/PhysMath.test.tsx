import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { COLORS } from '../design/tokens';
import { Sym, Var, Vec } from './PhysMath';

describe('PhysMath semantic colour correspondence', () => {
  it('binds formula symbols to design tokens when tone is provided', () => {
    const html = renderToStaticMarkup(
      <div>
        <Vec tone="field">B</Vec>
        <Var tone="current">I</Var>
        <Vec tone="force">F</Vec>
        <Var tone="resistance" sub="eff">R</Var>
        <Var tone="heat">P</Var>
        <Sym tone="electron" sup="−">e</Sym>
      </div>,
    );

    expect(html).toContain(`data-phys-tone="field"`);
    expect(html).toContain(COLORS.vectorB);
    expect(html).toContain(COLORS.vectorI);
    expect(html).toContain(COLORS.vectorF);
    expect(html).toContain(COLORS.danger);
    expect(html).toContain(COLORS.ionHot);
    expect(html).toContain(COLORS.electron);
  });

  it('omits inline colour when tone is unset', () => {
    const html = renderToStaticMarkup(<Var>t</Var>);
    expect(html).not.toContain('style=');
    expect(html).not.toContain('data-phys-tone');
  });
});
