import { CSSProperties, useEffect, useLayoutEffect, useRef } from 'react';
import { useMediaUrl } from './media';
import { BACKGROUNDS, estimateFontRatio, FONTS, SlideVideo, Theme } from './model';
import { Mode } from './store';
import './slide.css';

/**
 * Pinta una diapositiva con el tema. Es la misma para las miniaturas, la
 * vista «En vivo», la impresión (PDF) y la pantalla del proyector: el tamaño
 * de letra se calcula a partir de la altura, así se ve igual en todas.
 */
export function SlideView({
  text,
  footer,
  theme,
  bgImage,
  mode = 'normal',
  logoText = '',
  fill = false,
  className = '',
  image,
  full = false,
  rows = 0,
  logoImage = null,
  video,
  playVideo = false,
  videoSound = false,
  imageUrl,
}: {
  text: string | null;
  footer?: string;
  theme: Theme;
  bgImage: string | null;
  mode?: Mode;
  logoText?: string;
  /** Ocupar todo el contenedor (pantalla de salida) en lugar de 16:9 / 4:3 fijo. */
  fill?: boolean;
  className?: string;
  /** Imagen propia de la diapositiva (PowerPoint importado). */
  image?: string;
  /** La imagen es la diapositiva completa: sin texto ni tema encima. */
  full?: boolean;
  /** Máximo de renglones (pasajes de la Biblia): la letra se achica hasta caber. */
  rows?: number;
  /** Logo propio (imagen): en el modo «Logo» y, si el tema lo pide, en la esquina. */
  logoImage?: string | null;
  /** Video de la diapositiva (PowerPoint importado). */
  video?: SlideVideo;
  /** Reproducir el video (en vivo y en el proyector); si no, se queda la portada. */
  playVideo?: boolean;
  /** Con sonido (solo la pantalla del proyector, y si PowerPoint no lo silenció). */
  videoSound?: boolean;
  /** Dirección de la imagen ya resuelta (el 📱 control remoto recibe miniaturas de la compu). */
  imageUrl?: string | null;
}) {
  const stored = useMediaUrl(imageUrl === undefined ? image : null);
  const imgUrl = imageUrl === undefined ? stored : imageUrl;
  const vidUrl = useMediaUrl(playVideo ? video?.id : null);
  const vid = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const txt = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const cap = useRef<HTMLDivElement>(null);

  const ownImage = mode !== 'black' && mode !== 'logo' && imgUrl;
  const logoPic = mode === 'logo' && !!logoImage;
  const shown = mode === 'logo' ? (logoPic ? '' : logoText) : mode === 'normal' && !(full && ownImage) ? text ?? '' : '';
  const body = theme.upper ? shown.toUpperCase() : shown;

  // Ajustar el tamaño de letra al espacio (y volver a ajustar si cambia el tamaño)
  useLayoutEffect(() => {
    const b = box.current;
    const t = txt.current;
    if (!b || !t) return;
    const fit = () => {
      const H = b.clientHeight;
      const W = b.clientWidth;
      if (!H || !W) return;
      let size = estimateFontRatio(body || ' ', W / H, rows) * H * theme.scale;
      if (mode === 'logo') size *= 1.15;
      t.style.fontSize = `${size}px`;
      const inner = t.firstElementChild as HTMLElement | null;
      // Renglones que de verdad ocupa (la letra real puede ser más ancha que la estimada)
      const tooMany = () => !!rows && !!inner && body.trim() !== '' && Math.round(inner.offsetHeight / (size * 1.22)) > rows;
      for (let k = 0; k < 20 && size > 8 && (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1 || tooMany()); k++) {
        size *= 0.93;
        t.style.fontSize = `${size}px`;
      }
      if (foot.current) foot.current.style.fontSize = `${Math.max(7, H * 0.032)}px`;
      if (cap.current) cap.current.style.fontSize = `${Math.max(9, H * 0.05)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(b);
    return () => ro.disconnect();
  }, [body, theme.scale, theme.font, theme.align, mode, rows, logoPic, logoText]);

  const font = FONTS[theme.font];
  const showVideo = !!vidUrl && !!video && mode !== 'black' && mode !== 'logo';
  const muted = !videoSound || !!video?.muted;

  // Reproducir; si el navegador no deja con sonido, sin sonido
  useEffect(() => {
    const v = vid.current;
    if (!v || !showVideo) return;
    v.muted = muted;
    v.play().catch(() => {
      v.muted = true;
      void v.play().catch(() => undefined);
    });
  }, [showVideo, vidUrl, muted]);
  const corner = mode === 'normal' && theme.logoCorner && !!logoImage && !(full && ownImage);

  const bg: CSSProperties =
    mode === 'black'
      ? { background: '#000' }
      : ownImage && full
        ? { background: `#000 url(${imgUrl}) center / contain no-repeat` }
        : ownImage
          ? { backgroundImage: `url(${imgUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' }
          : theme.bg === 'image' && bgImage
        ? { backgroundImage: `url(${bgImage})`, backgroundSize: 'cover', backgroundPosition: 'center' }
        : { background: BACKGROUNDS[theme.bg === 'image' ? 'navy' : theme.bg].css };

  return (
    <div
      ref={box}
      className={`slide ${fill ? 'fill' : ''} ${className}`}
      style={{ ...bg, aspectRatio: fill ? undefined : theme.aspect === '4:3' ? '4 / 3' : '16 / 9' }}
    >
      {showVideo ? (
        <video
          ref={vid}
          key={vidUrl}
          className="slide-video"
          src={vidUrl!}
          autoPlay
          muted={muted}
          loop={video!.loop}
          playsInline
          disablePictureInPicture
          style={
            video!.rect
              ? { left: `${video!.rect[0] * 100}%`, top: `${video!.rect[1] * 100}%`, width: `${video!.rect[2] * 100}%`, height: `${video!.rect[3] * 100}%` }
              : { inset: 0, width: '100%', height: '100%', objectFit: full ? 'contain' : 'cover' }
          }
        />
      ) : null}
      {ownImage && !full && body ? (
        <div className="slide-dim" style={{ opacity: Math.max(theme.dim, 0.35) }} />
      ) : !ownImage && mode !== 'black' && theme.bg === 'image' && bgImage ? (
        <div className="slide-dim" style={{ opacity: theme.dim }} />
      ) : null}
      <div
        ref={txt}
        className={`slide-text ${theme.shadow ? 'shadow' : ''}`}
        style={{
          fontFamily: font.css,
          fontWeight: font.weight ?? 600,
          fontStyle: font.italic ? 'italic' : 'normal',
          color: theme.color,
          textAlign: theme.align,
          justifyContent: theme.align === 'left' ? 'flex-start' : 'center',
        }}
      >
        <div>{body}</div>
      </div>
      {logoPic ? (
        <div className="slide-logo">
          <img src={logoImage!} alt="" />
          {logoText.trim() ? (
            <div ref={cap} style={{ color: theme.color, fontFamily: font.footerCss ?? font.css, textTransform: font.footerUpper ? 'uppercase' : undefined }}>
              {logoText}
            </div>
          ) : null}
        </div>
      ) : null}
      {mode === 'normal' && theme.footer && footer && body ? (
        <div
          ref={foot}
          className={`slide-footer ${font.footerUpper ? 'data' : ''} ${theme.shadow ? '' : 'flat'}`}
          style={{ color: theme.color, fontFamily: font.footerCss ?? font.css, textAlign: theme.align, right: corner ? '22%' : undefined }}
        >
          {footer}
        </div>
      ) : null}
      {corner ? <img className="slide-logo-corner" src={logoImage!} alt="" /> : null}
    </div>
  );
}
