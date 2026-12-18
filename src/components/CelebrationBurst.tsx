import React, { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Award } from 'lucide-react';

export interface CelebrationEvent {
  id: number;
  title: string;
  subtitle: string;
}

interface CelebrationBurstProps {
  event: CelebrationEvent | null;
  onDone: () => void;
}

const PARTICLE_COLORS = [
  '#34d399', // mint emerald
  '#818cf8', // soft indigo
  '#38bdf8', // pastel sky
  '#f472b6', // pastel rose
  '#fbbf24', // soft amber
  '#a78bfa', // soft violet
];

const PARTICLES = Array.from({ length: 24 }, (_, idx) => {
  const angle = (idx / 24) * Math.PI * 2;
  const distance = 70 + (idx % 4) * 32;
  return {
    id: idx,
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance * 0.72 - 18,
    rotate: (idx % 2 === 0 ? 1 : -1) * (120 + idx * 14),
    size: idx % 3 === 0 ? 10 : 7,
    color: PARTICLE_COLORS[idx % PARTICLE_COLORS.length],
    isCircle: idx % 2 === 0,
  };
});

export const CelebrationBurst: React.FC<CelebrationBurstProps> = ({ event, onDone }) => {
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(onDone, 3400);
    return () => window.clearTimeout(timer);
  }, [event, onDone]);

  return (
    <AnimatePresence>
      {event && (
        <div
          key={event.id}
          className="fixed inset-x-0 top-16 z-50 pointer-events-none flex flex-col items-center justify-center px-4"
        >
          {/* Floating Pastel Particle Burst */}
          {!prefersReduced && (
            <div className="relative w-0 h-0">
              {PARTICLES.map((p) => (
                <motion.span
                  key={p.id}
                  initial={{ opacity: 0, x: 0, y: 0, scale: 0.3, rotate: 0 }}
                  animate={{
                    opacity: [0, 1, 1, 0],
                    x: p.x,
                    y: p.y + 42,
                    scale: [0.3, 1.15, 0.9, 0.5],
                    rotate: p.rotate,
                  }}
                  transition={{
                    duration: 1.45,
                    ease: [0.16, 1, 0.3, 1],
                    delay: (p.id % 6) * 0.025,
                  }}
                  style={{
                    backgroundColor: p.color,
                    width: p.size,
                    height: p.isCircle ? p.size : p.size * 0.55,
                    borderRadius: p.isCircle ? '9999px' : '3px',
                  }}
                  className="absolute block"
                />
              ))}
            </div>
          )}

          {/* Celebratory Toast Pill */}
          <motion.div
            initial={{ opacity: 0, y: -14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.28, ease: 'easeOut' }}
            className="bg-white/95 backdrop-blur-md shadow-xl shadow-emerald-900/10 rounded-2xl px-5 py-3.5 flex items-center gap-3 max-w-md pointer-events-auto"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-slate-900 leading-tight">
                {event.title}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">{event.subtitle}</div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
