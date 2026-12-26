'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** A modal with a heading. Escape and the close button both leave it. */
export function Dialog({ title, close, wide = false, children }: { title: string; close: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'cw-dialog lab-dialog lab-wide' : 'cw-dialog lab-dialog'} aria-labelledby="lab-dialog-title" onClose={close}>
      <div className="lab-dialog-head">
        <h2 id="lab-dialog-title">{title}</h2>
        <button type="button" className="btn" onClick={() => ref.current?.close()}>Close</button>
      </div>
      {children}
    </dialog>
  );
}
