import { useState } from 'react';

export type DataColumn = {
  key: string;
  label: string;
};

export type DataRow = Record<string, string | number>;

type ExperimentDataRecorderProps = {
  title: string;
  filePrefix: string;
  columns: readonly DataColumn[];
  captureRow: () => DataRow;
  presetQuery?: string;
};

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) return `"${str.replaceAll('"', '""')}"`;
  return str;
}

export function buildExperimentCsv(columns: readonly DataColumn[], rows: readonly DataRow[]): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const body = rows.map((row) => columns.map((c) => escapeCsvCell(row[c.key])).join(','));
  return `\uFEFF${[header, ...body].join('\r\n')}\r\n`;
}

/**
 * Shared classroom inquiry data table + CSV export + whiteboard/PPT preset link copy (ADR-058).
 *
 * Works 100% offline under `file://` without any external dependency.
 */
export function ExperimentDataRecorder({
  title,
  filePrefix,
  columns,
  captureRow,
  presetQuery,
}: ExperimentDataRecorderProps) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<DataRow[]>([]);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);

  const handleRecord = () => {
    setRows((prev) => [...prev, { '#': prev.length + 1, ...captureRow() }]);
    setOpen(true);
  };

  const handleExportCsv = () => {
    if (rows.length === 0) return;
    const allCols: DataColumn[] = [{ key: '#', label: '序号' }, ...columns];
    const csv = buildExperimentCsv(allCols, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filePrefix}-实验记录.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopyPresetLink = async () => {
    if (!presetQuery || typeof window === 'undefined') return;
    const base = `${window.location.origin === 'null' ? window.location.href.split(/[?#]/)[0] : `${window.location.origin}${window.location.pathname}`}`;
    const fullUrl = `${base}?${presetQuery}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopyFeedback('已复制当前预设链接');
    } catch {
      setCopyFeedback(`参数: ?${presetQuery}`);
    }
    window.setTimeout(() => setCopyFeedback(null), 2600);
  };

  return (
    <>
      <button
        type="button"
        className="secondary-action"
        data-testid="record-data-btn"
        onClick={handleRecord}
        title="记录当前实验参数与现象到课堂数据表"
      >
        记录数据{rows.length > 0 ? ` (${rows.length})` : ''}
      </button>
      {rows.length > 0 && (
        <button
          type="button"
          className="secondary-action"
          data-testid="toggle-data-table-btn"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起数据表' : '实验数据表'}
        </button>
      )}
      {open && (
        <div
          className="data-recorder-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <section className="data-recorder-modal" data-testid="experiment-data-modal">
            <header className="data-recorder-header">
              <div>
                <h3>{title}</h3>
                <p>已记录 {rows.length} 组课堂实验对照数据（支持离线导出 CSV）</p>
              </div>
              <div className="data-recorder-actions">
                <button type="button" className="primary-action" onClick={handleRecord}>
                  再记一组
                </button>
                <button type="button" className="secondary-action" onClick={handleExportCsv} disabled={rows.length === 0}>
                  导出 CSV
                </button>
                {presetQuery && (
                  <button type="button" className="secondary-action" onClick={handleCopyPresetLink}>
                    复制预设链接
                  </button>
                )}
                <button type="button" className="secondary-action" onClick={() => setRows([])} disabled={rows.length === 0}>
                  清空
                </button>
                <button type="button" className="secondary-action" onClick={() => setOpen(false)}>
                  关闭
                </button>
              </div>
            </header>
            {copyFeedback && <p className="data-recorder-feedback" role="status">{copyFeedback}</p>}
            {rows.length === 0 ? (
              <p className="data-recorder-empty">点击“再记一组”即可采集当前实验读数与现象。</p>
            ) : (
              <div className="data-recorder-table-wrap">
                <table className="data-recorder-table">
                  <thead>
                    <tr>
                      <th>序号</th>
                      {columns.map((c) => <th key={c.key}>{c.label}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, idx) => (
                      <tr key={idx}>
                        <td>{row['#']}</td>
                        {columns.map((c) => <td key={c.key}>{row[c.key]}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
