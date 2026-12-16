import { useEffect, useState } from 'react';
import { getBestTimes, type BestTimes } from '../api/posts';
import { type Platform } from '../api/brief';

// Suggested posting times for a platform (and the brief's industry). Optional extra: on failure it stays null
// and the date picker simply shows no suggestions.
export function useBestTimes(platform: Platform | null, briefId?: number | null): BestTimes | null {
  const [best, setBest] = useState<{ key: string; value: BestTimes } | null>(null);
  const key = `${platform}:${briefId ?? ''}`;

  useEffect(() => {
    if (!platform) return;
    let cancelled = false;
    getBestTimes({ platform, brief_id: briefId ?? undefined })
      .then((value) => { if (!cancelled) setBest({ key, value }); })
      .catch(() => { /* suggestions are optional */ });
    return () => { cancelled = true; };
  }, [platform, briefId, key]);

  return best && best.key === key ? best.value : null;
}
