import { useEffect, useRef, useState } from 'react';
import { User } from 'lucide-react';

const MAX_RETRIES = 2;
const RETRY_DELAYS_MS = [450, 1100];

interface PixelSpriteProps {
  src: string;
  alt: string;
  className?: string;
  fallbackName?: string;
}

export function PixelSprite({
  src,
  alt,
  className = '',
  fallbackName,
}: PixelSpriteProps) {
  const [retryCount, setRetryCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRetryCount(0);
    setFailed(false);
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#15171A]/92 border border-[#343841] px-4 py-6 text-[#B8B4AC] ${className}`}
        role="img"
        aria-label={alt}
      >
        <User className="w-10 h-10 mb-2 opacity-70" />
        <span className="text-xs font-editorial text-center">
          {fallbackName ?? alt}
        </span>
      </div>
    );
  }

  const activeSrc =
    retryCount === 0
      ? src
      : `${src}${src.includes('?') ? '&' : '?'}r=${retryCount}`;

  const handleError = () => {
    if (retryCount < MAX_RETRIES) {
      const delay = RETRY_DELAYS_MS[retryCount] ?? 1000;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = window.setTimeout(() => {
        setRetryCount((prev) => prev + 1);
      }, delay);
    } else {
      setFailed(true);
    }
  };

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading="eager"
      decoding="async"
      draggable={false}
      onError={handleError}
      className={`pixel-art select-none object-contain object-bottom drop-shadow-[0_10px_14px_rgba(0,0,0,0.65)] ${className}`}
    />
  );
}
