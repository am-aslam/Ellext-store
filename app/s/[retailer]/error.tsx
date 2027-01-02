'use client';

import ShopError from '@/app/shop/error';

export default function RetailerShopError(props: { error: Error; reset: () => void }) {
  return <div className="shop-page"><main className="shop-main"><ShopError {...props} /></main></div>;
}
