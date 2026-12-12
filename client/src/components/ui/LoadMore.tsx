import { secondaryBtn } from './styles';

// "Showing 20 of 134" plus a Load more button, shared by every paginated list.
export default function LoadMore({ shown, total, loading, onClick }: { shown: number; total: number; loading: boolean; onClick: () => void }) {
  if (total === 0) return null;
  return (
    <div className="mt-6 text-center">
      <p className="mb-3 text-xs text-zinc-500">Showing {shown} of {total}</p>
      {shown < total && (
        <button type="button" onClick={onClick} disabled={loading} className={secondaryBtn}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  );
}
