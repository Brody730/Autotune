import { IS_DESKTOP } from '../platform/desktop';
import { supabase } from './supabase';

/**
 * 💬 Comentarios de quienes usan la app (errores, ideas, lo que sea). Se guardan
 * en la tabla `feedback` de Supabase (`supabase/feedback.sql`): cualquiera puede
 * enviar, nadie puede leer desde la app; el dueño los ve en Supabase → Table
 * Editor → feedback. Si no hay nube (o la tabla no existe), se ofrece mandarlo
 * por correo.
 */

export const FEEDBACK_EMAIL = 'livestageassistant.app@gmail.com';

export type FeedbackKind = 'error' | 'mejora' | 'otro';

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  contact: string;
}

const context = () => ({
  section: location.hash.replace(/^#\/?/, '').split('/')[0] || 'inicio',
  app: IS_DESKTOP ? 'escritorio' : 'web',
  platform: navigator.userAgent.slice(0, 250),
});

/** true si quedó guardado en la nube; si no, lanza un error (usar `mailtoFor`). */
export async function sendFeedback(f: FeedbackInput): Promise<void> {
  if (!supabase) throw new Error('sin nube');
  const { error } = await supabase.from('feedback').insert({
    kind: f.kind,
    message: f.message.trim().slice(0, 5000),
    contact: f.contact.trim().slice(0, 200) || null,
    ...context(),
  });
  if (error) throw new Error(error.message);
}

const KIND_LABEL: Record<FeedbackKind, string> = { error: 'Algo falla', mejora: 'Idea / mejora', otro: 'Comentario' };

export function mailtoFor(f: FeedbackInput): string {
  const c = context();
  const body = `${f.message.trim()}\n\n—\nContacto: ${f.contact.trim() || '(no dejó)'}\nSección: ${c.section} · App: ${c.app}\n${c.platform}`;
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(`[Live Stage Assistant] ${KIND_LABEL[f.kind]}`)}&body=${encodeURIComponent(body)}`;
}
