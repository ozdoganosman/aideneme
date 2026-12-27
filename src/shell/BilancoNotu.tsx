import { bilancoKapsami } from '../core/fundamentals/donem';
import type { FundamentalsSnapshot } from '../core/fundamentals/types';

/**
 * "Bu filtre hangi bilançoya bakıyor?" — temel ölçüt kullanan ekranlarda.
 * Hepsi güncelse hiçbir şey çizmiyor.
 */
export function BilancoNotu({ snapshot }: { snapshot: FundamentalsSnapshot }) {
  const k = bilancoKapsami(snapshot.symbols, Date.now());
  if (k.eski === 0) return null;
  return (
    <span className="desk__muted" role="note">
      {k.guncel > 0
        ? `${k.guncel} şirkette ${k.donem} bilançosu var; ${k.eski} şirkette daha eskisi kullanılıyor.`
        : `${k.donem} bilançoları henüz yok; bütün temel ölçütler daha eski bilançoyla hesaplanıyor.`}
    </span>
  );
}
