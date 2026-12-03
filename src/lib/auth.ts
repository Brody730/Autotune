import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { startSync, stopSync } from './store';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';

/** Usuario actual (null = sin sesión o nube no configurada). */
export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!supabase);

  useEffect(() => {
    if (!supabase) return;
    let current: string | null = null;
    const apply = (u: User | null) => {
      setUser(u);
      setReady(true);
      if (u && u.id !== current) {
        current = u.id;
        void startSync(u.id);
      } else if (!u && current) {
        current = null;
        stopSync();
      }
    };
    supabase.auth.getSession().then(({ data }) => apply(data.session?.user ?? null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => apply(session?.user ?? null));
    return () => sub.subscription.unsubscribe();
  }, []);

  return { user, ready };
}

/** ¿Qué métodos de inicio de sesión están activos en Supabase? */
export function useProviders() {
  const [p, setP] = useState<{ google: boolean; email: boolean } | null>(null);
  useEffect(() => {
    if (!supabase) return;
    fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_ANON_KEY } })
      .then((r) => r.json())
      .then((s: { external?: { google?: boolean; email?: boolean } }) =>
        setP({ google: !!s.external?.google, email: s.external?.email !== false }),
      )
      .catch(() => setP({ google: false, email: true }));
  }, []);
  return p;
}

const redirectTo = () => window.location.origin + window.location.pathname;

export async function signInWithGoogle() {
  if (!supabase) return;
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectTo() } });
  if (error) throw error;
}

/**
 * Entrar sin contraseña: llega un correo con un enlace y un código. En la web
 * sirve cualquiera de los dos; en la app de escritorio solo el código (el
 * enlace abre el navegador, no la app).
 */
export async function signInWithEmail(email: string) {
  if (!supabase) return;
  const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo() } });
  if (error) throw new Error(authMessage(error.message));
}

/** Entra con el código del correo (6 a 10 dígitos). */
export async function verifyEmailCode(email: string, code: string) {
  if (!supabase) return;
  const token = code.replace(/\D/g, '');
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw new Error(authMessage(error.message));
}

/** Mensajes de Supabase en español (los más comunes). */
function authMessage(m: string): string {
  if (/invalid.*email|email.*invalid/i.test(m)) return 'Ese correo no es válido.';
  if (/rate limit|security purposes|only request this after/i.test(m)) return 'Espera un minuto antes de pedir otro correo.';
  if (/expired|invalid/i.test(m)) return 'El código no es válido o ya venció. Pide uno nuevo.';
  return m;
}

export async function signOut() {
  await supabase?.auth.signOut();
}
