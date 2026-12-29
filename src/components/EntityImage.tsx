import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isBuiltinIconKey } from '../engine/icon-catalog';
import { EntityIcon } from './EntityIcon';

// SVG <image> supports referrerpolicy but React's SVG typings omit it.
const NO_REFERRER = { referrerPolicy: 'no-referrer' };

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[1]?.[0] ?? ''}` : (parts[0] ?? '').slice(0, 2);
  return letters.toUpperCase();
}

/** True once the browser could not load `src`; resets when `src` changes. */
function useImageFailed(src: string | undefined): [boolean, () => void] {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return [failed || !src, () => setFailed(true)];
}

interface EntityImageProps {
  src: string | undefined;
  /** Optional compact icon: a built-in icon key or an image URL/data URL. */
  icon?: string;
  /** Name for alt text and the initials fallback. */
  name: string;
  category?: string;
  /** Box size: "badge" (18 px), "thumb" (22 px), "portrait" (52 px), "inspector" (wide, max 180 px tall). */
  size?: 'badge' | 'thumb' | 'portrait' | 'inspector';
  artCredit?: string;
  /** Renders nothing instead of the fallback when there is no src or icon. */
  hideWhenEmpty?: boolean;
  /** Allows clicking a loaded portrait/inspector image to open a full-size lightbox (default true). */
  zoomable?: boolean;
}

const ICON_PX: Record<NonNullable<EntityImageProps['size']>, number> = {
  badge: 13,
  thumb: 15,
  portrait: 26,
  inspector: 32,
};

/**
 * One way to show entity art and icons: lazy, fixed-size box, no referrer sent, click-to-enlarge
 * lightbox on larger sizes, and a clean SVG icon fallback when the picture URL is missing or fails
 * to load. Optional credit line underneath.
 */
export function EntityImage({
  src,
  icon,
  name,
  category,
  size = 'portrait',
  artCredit,
  hideWhenEmpty,
  zoomable = true,
}: EntityImageProps) {
  const iconIsUrl = Boolean(icon && !isBuiltinIconKey(icon));
  const iconKey = icon && isBuiltinIconKey(icon) ? icon : undefined;
  // Compact rows prefer an explicit icon; larger boxes prefer the full picture.
  const isCompact = size === 'badge' || size === 'thumb';
  const primarySrc = isCompact ? (iconIsUrl ? icon : iconKey ? undefined : src) : (src ?? (iconIsUrl ? icon : undefined));
  const [failed, onError] = useImageFailed(primarySrc);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!lightboxOpen || !dlg) return;
    if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
  }, [lightboxOpen]);

  if (!src && !icon && hideWhenEmpty) return null;

  const showImg = Boolean(primarySrc && !failed);
  const canZoom = showImg && zoomable && !isCompact;

  const openLightbox = () => setLightboxOpen(true);
  const closeLightbox = () => {
    const dlg = dialogRef.current;
    if (dlg && dlg.open) dlg.close();
    setLightboxOpen(false);
  };

  return (
    <figure className={`entity-image entity-image--${size}`}>
      {showImg ? (
        canZoom ? (
          <button
            type="button"
            className="entity-image__zoom-btn"
            aria-label={`View larger image of ${name}`}
            title="Click to enlarge"
            onClick={openLightbox}
          >
            <img
              src={primarySrc}
              alt={name}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={onError}
            />
          </button>
        ) : (
          <img
            src={primarySrc}
            alt={isCompact ? '' : name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={onError}
          />
        )
      ) : (
        <span className="entity-image__fallback" role="img" aria-label={name} data-category={category}>
          {size === 'inspector' ? (
            <>
              <EntityIcon icon={iconKey} category={category} size={ICON_PX[size]} className="entity-image__glyph" />
              <span>{initialsOf(name)}</span>
            </>
          ) : (
            <EntityIcon icon={iconKey} category={category} size={ICON_PX[size]} />
          )}
        </span>
      )}
      {artCredit && size === 'inspector' ? <figcaption className="entity-image__credit">{artCredit}</figcaption> : null}
      {canZoom && lightboxOpen ? (
        <dialog
          ref={dialogRef}
          className="entity-image__lightbox"
          aria-label={name}
          onClose={() => setLightboxOpen(false)}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeLightbox();
          }}
        >
          <div className="entity-image__lightbox-body">
            <div className="entity-image__lightbox-head">
              <strong>{name}</strong>
              <button type="button" className="btn btn-sm" onClick={closeLightbox}>
                Close
              </button>
            </div>
            <img src={primarySrc} alt={name} referrerPolicy="no-referrer" />
            {artCredit ? <p className="entity-image__credit">{artCredit}</p> : null}
          </div>
        </dialog>
      ) : null}
    </figure>
  );
}

interface TokenPortraitProps {
  href: string | undefined;
  x: number;
  y: number;
  size: number;
  clipPath: string;
  /** Shown instead of the picture when it cannot be loaded. */
  fallback: ReactNode;
}

/** Battlemap token picture (SVG <image>); falls back to `fallback` when the URL does not load. */
export function TokenPortrait({ href, x, y, size, clipPath, fallback }: TokenPortraitProps) {
  const [failed, onError] = useImageFailed(href);
  if (failed || !href) return <>{fallback}</>;
  return (
    <image
      href={href}
      x={x}
      y={y}
      width={size}
      height={size}
      preserveAspectRatio="xMidYMid slice"
      clipPath={clipPath}
      {...NO_REFERRER}
      onError={onError}
    />
  );
}
