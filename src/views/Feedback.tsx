import { FormEvent, useEffect, useState } from 'react';
import { FeedbackKind, mailtoFor, sendFeedback } from '../lib/feedback';
import { useAuth } from '../lib/auth';
import { DONATE_LABEL, DONATE_URL, showDonations } from '../lib/config';

/**
 * 💬 «Enviar comentarios» (errores, ideas) y ❤ «Apoyar el proyecto».
 * `openFeedback()` abre la ventana desde cualquier parte; `<FeedbackHost />`
 * vive una sola vez en el Shell.
 */

const EVENT = 'lsa-feedback';
export const openFeedback = (kind: FeedbackKind = 'mejora') => window.dispatchEvent(new CustomEvent(EVENT, { detail: kind }));

const KINDS: { id: FeedbackKind; label: string; hint: string }[] = [
  { id: 'error', label: '🐞 Algo falla', hint: '¿Qué hiciste, qué esperabas y qué pasó? Si puedes, en qué sección.' },
  { id: 'mejora', label: '💡 Una idea', hint: '¿Qué te gustaría que hiciera la app? ¿Cómo te ayudaría en tu iglesia?' },
  { id: 'otro', label: '💬 Otro', hint: 'Lo que quieras decirnos.' },
];

export function FeedbackHost() {
  const [kind, setKind] = useState<FeedbackKind | null>(null);
  useEffect(() => {
    const h = (e: Event) => setKind((e as CustomEvent<FeedbackKind>).detail ?? 'mejora');
    window.addEventListener(EVENT, h);
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return kind ? <FeedbackDialog initial={kind} onClose={() => setKind(null)} /> : null;
}

function FeedbackDialog({ initial, onClose }: { initial: FeedbackKind; onClose(): void }) {
  const { user } = useAuth();
  const [kind, setKind] = useState<FeedbackKind>(initial);
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState(user?.email ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'mail'>('idle');

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState('sending');
    try {
      await sendFeedback({ kind, message, contact });
      setState('sent');
    } catch {
      setState('mail');
    }
  };

  const k = KINDS.find((x) => x.id === kind)!;
  return (
    <div className="overlay" onClick={onClose}>
      <div className="fb-dialog" role="dialog" aria-label="Enviar comentarios" onClick={(e) => e.stopPropagation()}>
        <div className="fb-head">
          <h2>💬 Enviar comentarios</h2>
          <button className="ctl icon" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        {state === 'sent' ? (
          <div className="fb-done">
            <p className="ok-text">✓ ¡Gracias! Lo recibimos.</p>
            <p className="muted-text">{contact.trim() ? 'Si hace falta, te escribimos.' : 'Lo leemos todo, aunque no podamos contestar a cada uno.'}</p>
            <button className="cta" onClick={onClose}>
              Cerrar
            </button>
          </div>
        ) : state === 'mail' ? (
          <div className="fb-done">
            <p>No se pudo enviar desde aquí (¿sin internet?). Mándalo por correo, ya va escrito:</p>
            <a className="cta" href={mailtoFor({ kind, message, contact })}>
              ✉ Enviarlo por correo
            </a>
            <button className="ctl" onClick={() => setState('idle')}>
              Volver
            </button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <p className="muted-text">Reporta un error o cuéntanos qué mejorarías. Lo lee quien hace la app.</p>
            <div className="fb-kinds" role="radiogroup" aria-label="Tipo">
              {KINDS.map((x) => (
                <button key={x.id} type="button" role="radio" aria-checked={kind === x.id} className={`ctl small ${kind === x.id ? 'active' : ''}`} onClick={() => setKind(x.id)}>
                  {x.label}
                </button>
              ))}
            </div>
            <textarea required minLength={3} maxLength={5000} rows={6} placeholder={k.hint} value={message} onChange={(e) => setMessage(e.target.value)} autoFocus />
            <label className="fb-contact">
              Tu correo o WhatsApp (opcional, para responderte)
              <input value={contact} maxLength={200} onChange={(e) => setContact(e.target.value)} placeholder="tu@correo.com" />
            </label>
            <p className="muted-text small-note">Se envía también la sección donde estás y tu sistema (para encontrar el error). Nada más.</p>
            <div className="fb-foot">
              <button type="button" className="ctl" onClick={onClose}>
                Cancelar
              </button>
              <button className="cta" type="submit" disabled={state === 'sending' || message.trim().length < 3}>
                {state === 'sending' ? 'Enviando…' : 'Enviar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** ❤ Tarjeta para apoyar el proyecto (Inicio). */
export function SupportCard() {
  if (!showDonations) return null;
  return (
    <section className="home-support">
      <span className="home-support-heart" aria-hidden>
        ❤
      </span>
      <div>
        <b>Live Stage Assistant es gratis y sin anuncios</b>
        <p className="muted-text">
          Se hace para servir al ministerio de alabanza. Si le sirve a tu iglesia, apóyala con lo que quieras: ayuda a pagar los servidores y a seguir mejorándola.
        </p>
      </div>
      <div className="home-support-btns">
        <a className={`cta ${/ko-fi/i.test(DONATE_URL) ? 'kofi' : 'paypal'}`} href={DONATE_URL} target="_blank" rel="noreferrer">
          {DONATE_LABEL}
        </a>
        <button className="ctl" onClick={() => openFeedback('mejora')}>
          💬 Enviar comentarios
        </button>
      </div>
    </section>
  );
}
