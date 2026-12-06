import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, type ReactNode } from 'react';
import { IconButton } from './Button';

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  dismissible = true,
}: {
  open: boolean;
  onClose?: () => void;
  title?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) onClose?.();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose, dismissible]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div
            className="absolute inset-0 bg-midnight/80 backdrop-blur-sm"
            onClick={() => dismissible && onClose?.()}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={typeof title === 'string' ? title : 'Dialog'}
            className="relative z-10 max-h-[92dvh] w-full overflow-y-auto rounded-t-[24px] border-t-2 border-gold/40 bg-night p-5 pb-[calc(1.25rem+var(--safe-bottom))] shadow-[0_-10px_40px_rgba(0,0,0,0.6)] sm:max-w-md sm:rounded-[24px] sm:border-2 sm:pb-5"
            initial={{ y: 60, opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 30 }}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg text-cream">{title}</h2>
              {dismissible && (
                <IconButton label="Close" onClick={onClose} className="h-9 w-9">
                  ✕
                </IconButton>
              )}
            </div>
            {children}
            {footer && <div className="mt-5">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
