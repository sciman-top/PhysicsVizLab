import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { buildExperimentCsv, ExperimentDataRecorder } from './ExperimentDataRecorder';

describe('ExperimentDataRecorder', () => {
  it('builds UTF-8 BOM CSV with proper quoting for Chinese physics tables', () => {
    const csv = buildExperimentCsv(
      [
        { key: 'u', label: '物距 u (cm)' },
        { key: 'note', label: '像性, 说明' },
      ],
      [
        { u: '25.0', note: '倒立、缩小"实像"' },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('物距 u (cm),"像性, 说明"');
    expect(csv).toContain('25.0,"倒立、缩小""实像"""');
  });

  it('renders the record button cleanly during SSR', () => {
    const html = renderToString(
      <ExperimentDataRecorder
        title="测试记录表"
        filePrefix="test"
        columns={[{ key: 'I', label: '电流' }]}
        captureRow={() => ({ I: '2.0' })}
      />,
    );
    expect(html).toContain('记录数据');
    expect(html).toContain('data-testid="record-data-btn"');
  });
});
