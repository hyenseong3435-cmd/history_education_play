import { useEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';

const MAX_RETRIES = 2;
const RETRY_DELAYS_MS = [450, 1100];

interface ResilientBackgroundProps {
  src: string;
  alt: string;
  className?: string;
  imageClassName?: string;
  overlayClassName?: string;
}

export function ResilientBackground({
  src,
  alt,
  className = '',
  imageClassName = '',
  overlayClassName = 'bg-gradient-to-t from-[#0E0F11] via-[#0E0F11]/25 to-[#0E0F11]/50',
}: ResilientBackgroundProps) {
  const [retryCount, setRetryCount] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setRetryCount(0);
    setFailed(false);
    setLoaded(false);
    return () => {
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [src]);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [src, retryCount]);

  if (failed || !src) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-[#191B1F] via-[#131518] to-[#0D0E10] ${className}`}
        role="img"
        aria-label={alt}
      >
        <div
          className="absolute inset-0 opacity-15"
          style={{
            backgroundImage: 'radial-gradient(#9E9A90 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center text-[#8B8A84] p-6 text-center">
          <MapPin className="w-7 h-7 mb-2 opacity-60" />
          <p className="font-editorial text-sm">{alt}</p>
        </div>
        <div className={`absolute inset-0 ${overlayClassName}`} />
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
    <div className={`relative overflow-hidden bg-[#0E0F11] ${className}`}>
      <img
        ref={imgRef}
        src={activeSrc}
        alt={alt}
        loading="eager"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        className={`absolute inset-0 w-full h-full object-cover object-center pixel-art transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-95'
        } ${imageClassName}`}
      />
      <div
        className={`absolute inset-0 pointer-events-none ${overlayClassName}`}
      />
    </div>
  );
}
