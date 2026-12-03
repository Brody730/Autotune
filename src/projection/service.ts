import { proj } from './store';
import { loadItem, trackPlayer, unload } from './trackPlayer';

/**
 * ▶ Llevar el culto en vivo siguiendo la línea del tiempo:
 *  - Iniciar: la línea arranca a esta hora y se va a la primera parte.
 *  - Siguiente parte (tecla N): pasa al siguiente elemento del orden. Si tiene
 *    diapositivas las pone en vivo; si tiene pista, la toca; si es un momento
 *    sin diapositivas (Ofrenda, Oración…), en la pantalla queda solo el fondo.
 *  - Terminar: regresa la hora planeada.
 */

export async function goToPart(id: string) {
  const item = proj.get().items.find((i) => i.id === id);
  if (!item) return;
  // La pista de la parte anterior ya no va
  const tp = trackPlayer.get();
  if (tp.itemId && tp.itemId !== id) await unload();
  if (item.trackId) {
    await loadItem(item.id, true); // toca la pista y pone la primera diapositiva
    if (!proj.get().live || proj.get().live!.itemId !== id) proj.setCursor(id);
  } else if (item.slides.length) proj.goLive(item.id, 0);
  else proj.setCursor(item.id);
}

/** La parte siguiente a la actual (o la primera). */
export function nextPartId(): string | null {
  const { items, cursor, live } = proj.get();
  const cur = cursor ?? live?.itemId ?? null;
  const i = cur ? items.findIndex((x) => x.id === cur) : -1;
  return items[i + 1]?.id ?? null;
}

export async function startService() {
  proj.startRun();
  const first = proj.get().items[0];
  if (first) await goToPart(first.id);
}

export async function nextPart() {
  const id = nextPartId();
  if (id) await goToPart(id);
}

export async function endService() {
  await unload();
  proj.endRun();
  proj.setMode('logo');
}
