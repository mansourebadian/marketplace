'use client';

import Image from 'next/image';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';

type SalonMobileGalleryProps = {
  images: string[];
  salonName: string;
  unoptimized: boolean;
};

export default function SalonMobileGallery({ images, salonName, unoptimized }: SalonMobileGalleryProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const touchStart = useRef<number | null>(null);
  const move = (direction: number) => setActiveIndex(index => (index + direction + images.length) % images.length);

  return (
    <section aria-label="تصاویر سالن" className="relative mb-10 w-full min-w-0 max-w-full overflow-hidden rounded-2xl bg-gray-100 md:hidden" dir="rtl">
      <div
        className="relative h-[340px] w-full touch-pan-y"
        onTouchStart={event => { touchStart.current = event.touches[0]?.clientX ?? null; }}
        onTouchEnd={event => {
          if (touchStart.current === null || images.length < 2) return;
          const end = event.changedTouches[0]?.clientX;
          if (end === undefined) return;
          const distance = end - touchStart.current;
          touchStart.current = null;
          if (Math.abs(distance) > 40) move(distance > 0 ? 1 : -1);
        }}
        onTouchCancel={() => { touchStart.current = null; }}
      >
        <Image
          src={images[activeIndex]}
          alt={`تصویر ${(activeIndex + 1).toLocaleString('fa-IR')} از ${salonName}`}
          fill
          sizes="(max-width: 767px) 100vw, 0px"
          unoptimized={unoptimized}
          className="object-contain"
        />
      </div>
      {images.length > 1 && <>
        <button type="button" aria-label="تصویر قبلی" onClick={() => move(-1)} className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow">
          <ChevronRight size={20} />
        </button>
        <button type="button" aria-label="تصویر بعدی" onClick={() => move(1)} className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-900 shadow">
          <ChevronLeft size={20} />
        </button>
        <div aria-live="polite" aria-atomic="true" className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1 text-sm text-white">
          {`${(activeIndex + 1).toLocaleString('fa-IR')} / ${images.length.toLocaleString('fa-IR')}`}
        </div>
      </>}
    </section>
  );
}
