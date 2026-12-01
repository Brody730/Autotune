import { CSSProperties, useLayoutEffect, useRef } from 'react';
import { BACKGROUNDS, estimateFontRatio, FONTS, Theme } from './model';
import { Mode } from './store';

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
}) {
  const box = useRef<HTMLDivElement>(null);
  const txt = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);

  const shown = mode === 'logo' ? logoText : mode === 'normal' ? text ?? '' : '';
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
      let size = estimateFontRatio(body || ' ', W / H) * H * theme.scale;
      if (mode === 'logo') size *= 1.15;
      t.style.fontSize = `${size}px`;
      for (let k = 0; k < 14 && size > 8 && (t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1); k++) {
        size *= 0.9;
        t.style.fontSize = `${size}px`;
      }
      if (foot.current) foot.current.style.fontSize = `${Math.max(7, H * 0.032)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(b);
    return () => ro.disconnect();
  }, [body, theme.scale, theme.font, theme.align, mode]);

  const bg: CSSProperties =
    mode === 'black'
      ? { background: '#000' }
      : theme.bg === 'image' && bgImage
        ? { backgroundImage: `url(${bgImage})`, backgroundSize: 'cover', backgroundPosition: 'center' }
        : { background: BACKGROUNDS[theme.bg === 'image' ? 'navy' : theme.bg].css };

  return (
    <div
      ref={box}
      className={`slide ${fill ? 'fill' : ''} ${className}`}
      style={{ ...bg, aspectRatio: fill ? undefined : theme.aspect === '4:3' ? '4 / 3' : '16 / 9' }}
    >
      {mode !== 'black' && theme.bg === 'image' && bgImage ? <div className="slide-dim" style={{ opacity: theme.dim }} /> : null}
      <div
        ref={txt}
        className={`slide-text ${theme.shadow ? 'shadow' : ''}`}
        style={{ fontFamily: FONTS[theme.font].css, color: theme.color, textAlign: theme.align, justifyContent: theme.align === 'left' ? 'flex-start' : 'center' }}
      >
        <div>{body}</div>
      </div>
      {mode === 'normal' && theme.footer && footer && text ? (
        <div ref={foot} className="slide-footer" style={{ color: theme.color, fontFamily: FONTS[theme.font].css, textAlign: theme.align }}>
          {footer}
        </div>
      ) : null}
    </div>
  );
}
