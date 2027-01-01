import {
  createContext,
  useCallback,
  useContext,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

interface PendingConfirm {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();

  const confirm = useCallback<ConfirmFn>((options) => {
    return new Promise<boolean>((resolve) => {
      setPending((prev) => {
        if (prev) prev.resolve(false);
        return { options, resolve };
      });
    });
  }, []);

  const settle = useCallback((accepted: boolean) => {
    setPending((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  }, []);

  useDialogA11y(Boolean(pending), dialogRef, () => settle(false), cancelBtnRef);

  const isDanger = pending?.options.tone === 'danger';

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending &&
        createPortal(
          <div
            className="modal-backdrop confirm-dialog-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) settle(false);
            }}
          >
            <div
              ref={dialogRef}
              className="confirm-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={pending.options.message ? descId : undefined}
              tabIndex={-1}
            >
              <div className="confirm-dialog-body">
                <div className={`confirm-dialog-icon ${isDanger ? 'is-danger' : ''}`}>
                  {isDanger ? <AlertTriangle size={18} /> : <HelpCircle size={18} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 id={titleId} className="confirm-dialog-title">
                    {pending.options.title}
                  </h2>
                  {pending.options.message && (
                    <p id={descId} className="confirm-dialog-message">
                      {pending.options.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="confirm-dialog-footer">
                <button
                  ref={cancelBtnRef}
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => settle(false)}
                >
                  {pending.options.cancelLabel || '取消'}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${isDanger ? 'btn-danger' : 'btn-primary'}`}
                  onClick={() => settle(true)}
                >
                  {pending.options.confirmLabel}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    return async (opts) => window.confirm(opts.message ? `${opts.title}\n\n${opts.message}` : opts.title);
  }
  return ctx;
}
