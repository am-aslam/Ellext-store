'use client';

export default function ShopError({ reset }: { error: Error; reset: () => void }) {
  return <div className="shop-state" role="alert"><strong>The shop could not be loaded</strong><p>Check your connection and try again.</p><button type="button" onClick={reset}>Try again</button></div>;
}
