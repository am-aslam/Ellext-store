import Link from 'next/link';

export default function ProductNotFound() {
  return <div className="shop-state"><strong>Product not found</strong><p>It may have been removed or the link may be wrong.</p><Link href="/shop">See all products</Link></div>;
}
