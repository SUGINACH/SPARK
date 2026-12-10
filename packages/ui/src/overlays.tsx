import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

/** Modal dialog on the native <dialog> element: focus trap, Esc to close and inert background for free. */
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sp-dialog" aria-labelledby={titleId} onClose={onClose} onCancel={onClose}>
      <div className="sp-dialog__head">
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className="sp-dialog__body">{open ? children : null}</div>
    </dialog>
  );
}

interface ToastApi {
  show(message: string): void;
}
const ToastContext = createContext<ToastApi>({ show: () => undefined });

/** Short confirmations ("Saved"), announced politely to screen readers. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; message: string }[]>([]);
  const show = useCallback((message: string) => {
    const id = Date.now() + Math.random();
    setItems((xs) => [...xs, { id, message }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="sp-toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div className="sp-toast" key={t.id}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
