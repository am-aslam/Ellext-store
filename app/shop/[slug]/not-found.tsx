import Link from 'next/link';

export default function ProductNotFound() {
  return <div className="shop-state"><strong>This product is not available</strong><p>It may be sold out, or the link may be wrong.</p><Link href="/shop">See all products</Link></div>;
}
