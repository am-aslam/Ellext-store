'use client';

import Link from 'next/link';

export default function OrdersError({ reset }: { error: Error; reset: () => void }) {
  return <div className="inbox-state" role="alert"><strong>This order could not be loaded</strong><p>Check your connection and try again.</p><button type="button" onClick={reset}>Try again</button><Link href="/orders">Back to orders</Link></div>;
}
