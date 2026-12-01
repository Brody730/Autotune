import { ReactNode, useState } from 'react';
import { HelpDrawer } from '../help/HelpDrawer';
import { SectionId } from './sections';

/** Botón «Cómo se usa» de una sección (abre el panel con los pasos). */
export function HelpButton({ section, extra }: { section: SectionId; extra?(close: () => void): ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button className="ctl help-btn" data-tour="help" onClick={() => setOpen(true)} title="Instrucciones de esta sección">
        ❔ <span>Cómo se usa</span>
      </button>
      {open ? <HelpDrawer section={section} onClose={close} extra={extra?.(close)} /> : null}
    </>
  );
}
