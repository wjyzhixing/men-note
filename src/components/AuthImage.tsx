import React, { useEffect, useRef, useState } from 'react';
import { resolveApiUrl } from '../services/api';
import { isProtectedUploadUrl, resolveAuthorizedMediaUrl } from '../utils/authMedia';

interface AuthImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string;
  fallbackText?: string;
  onMediaError?: () => void;
}

export const AuthImage: React.FC<AuthImageProps> = ({
  src,
  alt = '',
  className = '',
  fallbackText = '照片暂不可用',
  onMediaError,
  ...rest
}) => {
  const needsAuth = Boolean(src && isProtectedUploadUrl(src));
  const onMediaErrorRef = useRef(onMediaError);
  onMediaErrorRef.current = onMediaError;
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (!src) return null;
    if (src.startsWith('data:') || src.startsWith('blob:')) return src;
    return needsAuth ? null : resolveApiUrl(src);
  });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!src) {
      setResolvedSrc(null);
      return;
    }
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      setResolvedSrc(src);
      return;
    }
    if (!isProtectedUploadUrl(src)) {
      setResolvedSrc(resolveApiUrl(src));
      return;
    }

    setResolvedSrc(null);
    resolveAuthorizedMediaUrl(src).then((url) => {
      if (!active) return;
      if (url) {
        setResolvedSrc(url);
      } else {
        setFailed(true);
        onMediaErrorRef.current?.();
      }
    });

    return () => {
      active = false;
    };
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex items-center justify-center bg-[#F4ECE1] text-[11px] text-[#9E8B7A] ${className}`}
        aria-label={alt || fallbackText}
      >
        <span className="px-2 text-center">{fallbackText}</span>
      </div>
    );
  }

  if (!resolvedSrc) {
    return <div className={`animate-pulse bg-[#F4ECE1] ${className}`} aria-label={alt} />;
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      onError={() => {
        setFailed(true);
        onMediaErrorRef.current?.();
      }}
      {...rest}
    />
  );
};
