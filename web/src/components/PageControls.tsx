interface PageControlsProps {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}

export function PageControls({ page, total, pageSize, onChange }: PageControlsProps) {
  const pages = Math.ceil(total / pageSize);
  if (pages < 2) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        上一页
      </button>
      <span className="mono">{page} / {pages}</span>
      <button className="btn btn-secondary btn-sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        下一页
      </button>
    </div>
  );
}
