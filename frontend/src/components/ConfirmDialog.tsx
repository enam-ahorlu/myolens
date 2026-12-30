/**
 * A question to answer before something that cannot be taken back.
 *
 * The native dialog, because it keeps focus inside, closes on Escape and hides the page behind it
 * without any code here. The safe answer has the focus first, and the button says what it does.
 */

import { useEffect, useRef, type ReactNode } from "react";

export function ConfirmDialog({
  title,
  confirmLabel,
  cancelLabel,
  danger = false,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  confirmLabel: string;
  /** Left out when there is only one thing to say yes to. */
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const opened = dialog.current;
    const before = document.activeElement;
    opened?.showModal();
    first.current?.focus();
    return () => {
      opened?.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id="dialog-title" className="card__title">
        {title}
      </h2>
      {children}
      <div className="row dialog__actions">
        {cancelLabel && (
          <button ref={first} type="button" className="button button--secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
        )}
        <button
          ref={cancelLabel ? undefined : first}
          type="button"
          className={danger ? "button button--danger" : "button"}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
