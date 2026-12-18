import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, CloudOff, Info, AlertCircle, X } from 'lucide-react';
import { ToastMessage } from '../types';

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

const TONE_META: Record<
  ToastMessage['tone'],
  { icon: React.ElementType; iconClass: string; bgClass: string }
> = {
  success: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-600',
    bgClass: 'bg-white/95 text-slate-800',
  },
  info: {
    icon: Info,
    iconClass: 'text-indigo-600',
    bgClass: 'bg-white/95 text-slate-800',
  },
  warning: {
    icon: CloudOff,
    iconClass: 'text-amber-600',
    bgClass: 'bg-amber-50/95 text-amber-950',
  },
  error: {
    icon: AlertCircle,
    iconClass: 'text-rose-600',
    bgClass: 'bg-rose-50/95 text-rose-950',
  },
};

export const ToastStack: React.FC<ToastStackProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 right-4 z-40 flex flex-col gap-2 max-w-xs w-full pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const meta = TONE_META[toast.tone];
          const Icon = meta.icon;
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className={`pointer-events-auto rounded-2xl shadow-lg shadow-slate-900/8 backdrop-blur-md px-4 py-3 flex items-center gap-2.5 text-xs font-semibold ${meta.bgClass}`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${meta.iconClass}`} />
              <span className="flex-1 leading-snug">{toast.text}</span>
              <button
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="p-1 rounded-lg opacity-60 hover:opacity-100 transition shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
