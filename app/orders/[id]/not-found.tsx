import Link from 'next/link';

export default function OrderNotFound() {
  return <div className="inbox-state"><strong>Order not found</strong><p>Check the order number and try again.</p><Link href="/orders">Back to orders</Link></div>;
}
