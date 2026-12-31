'use client';

import Image from 'next/image';
import { useState } from 'react';

export function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const [selected, setSelected] = useState(0);
  return <div className="shop-gallery">
    <div className="shop-gallery-main"><Image src={images[selected]} alt={`${name}, photo ${selected + 1} of ${images.length}`} fill sizes="(max-width: 700px) 100vw, 560px" priority /></div>
    {images.length > 1 && <div className="shop-thumbs">{images.map((image, index) => <button key={image} type="button" aria-label={`Show photo ${index + 1}`} aria-pressed={index === selected} onClick={() => setSelected(index)}><Image src={image} alt="" fill sizes="72px" /></button>)}</div>}
  </div>;
}
