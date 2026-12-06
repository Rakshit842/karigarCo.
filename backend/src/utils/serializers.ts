import { round2 } from '../models';

/** Average rating helper -> { avgRating: "4.5" | null, reviewCount } (same shape the frontend already expects). */
export const ratingStats = (reviews: Array<{ rating: number }> = []) => {
  const n = reviews.length;
  return {
    avgRating: n ? (reviews.reduce((a, r) => a + r.rating, 0) / n).toFixed(1) : null,
    reviewCount: n,
  };
};

/**
 * Turn a (populated) Product document into the JSON the frontend expects.
 *  - images: primary image first; `primaryOnly` returns just that one (list/card views)
 *  - reviews are removed (only rating stats are exposed) unless `keepReviews`
 */
export function productJSON(
  doc: any,
  opts: { primaryOnly?: boolean; withRating?: boolean; keepReviews?: boolean } = {}
) {
  const p = typeof doc?.toJSON === 'function' ? doc.toJSON() : { ...doc };
  const images = [...(p.images || [])].sort(
    (a: any, b: any) => Number(!!b.isPrimary) - Number(!!a.isPrimary) || (a.sortOrder || 0) - (b.sortOrder || 0)
  );
  p.images = opts.primaryOnly ? images.slice(0, 1) : images;
  if (opts.withRating) {
    Object.assign(p, ratingStats(p.reviews || []));
    if (!opts.keepReviews) delete p.reviews;
  }
  return p;
}

export const money = round2;

/** Escape user input before using it inside a RegExp (safe, case-insensitive search). */
export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
