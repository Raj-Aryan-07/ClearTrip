import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import { ArrowUp } from 'lucide-react';

export const SMOOTH_EASE = [0.16, 1, 0.3, 1] as const;

export const ScrollProgressBar: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 150,
    damping: 26,
    mass: 0.35,
  });

  return (
    <div className="no-print fixed top-0 left-0 right-0 z-50 h-[3px] bg-slate-200/20 dark:bg-obsidian-800/40 pointer-events-none">
      <motion.div
        className="h-full origin-left bg-gradient-to-r from-coral-500 via-amber-400 to-calmBlue-500"
        style={{ scaleX }}
      />
    </div>
  );
};

export const ScrollReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  className?: string;
}> = ({ children, delay = 0, distance = 18, className = '' }) => (
  <motion.div
    data-scroll-reveal=""
    initial={{ opacity: 0, y: distance, scale: 0.985 }}
    whileInView={{ opacity: 1, y: 0, scale: 1 }}
    viewport={{ once: true, amount: 0.12 }}
    transition={{ duration: 0.65, delay, ease: SMOOTH_EASE }}
    style={{ willChange: 'transform, opacity' }}
    className={className}
  >
    {children}
  </motion.div>
);

export const ScrollParallax: React.FC<{
  children?: React.ReactNode;
  speed?: number;
  className?: string;
}> = ({ children, speed = 0.06, className = '' }) => {
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, (v) => v * speed);
  return (
    <motion.div style={{ y, willChange: 'transform' }} className={className}>
      {children}
    </motion.div>
  );
};

export const ScrollToTopButton: React.FC = () => {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 360);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          initial={{ opacity: 0, scale: 0.85, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, y: 12 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Scroll to top"
          className="no-print fixed bottom-24 right-4 z-30 p-2.5 rounded-full glass-card border border-slate-200/80 dark:border-white/15 shadow-elevated text-slate-600 dark:text-slate-200 hover:text-coral-500 transition-colors"
        >
          <ArrowUp className="w-4 h-4" />
        </motion.button>
      )}
    </AnimatePresence>
  );
};

export const StaggerContainer: React.FC<{
  children: React.ReactNode;
  className?: string;
  staggerDelay?: number;
}> = ({ children, className = '', staggerDelay = 0.06 }) => (
  <motion.div
    initial="hidden"
    animate="visible"
    variants={{
      hidden: { opacity: 0 },
      visible: {
        opacity: 1,
        transition: { staggerChildren: staggerDelay },
      },
    }}
    className={className}
  >
    {children}
  </motion.div>
);

export const StaggerItem: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <motion.div
    variants={{
      hidden: { opacity: 0, y: 12, scale: 0.985 },
      visible: {
        opacity: 1,
        y: 0,
        scale: 1,
        transition: { duration: 0.45, ease: SMOOTH_EASE },
      },
    }}
    style={{ willChange: 'transform, opacity' }}
    className={className}
  >
    {children}
  </motion.div>
);

/**
 * Viewport-gated animated route-ribbon canvas (pauses off-screen via IntersectionObserver).
 */
export const HeroRibbonCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: '100px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let cssW = Math.min(window.innerWidth, 1200);
    const cssH = 420;
    const applyScale = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      cssW = Math.min(window.innerWidth, 1200);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    applyScale();
    let t = 0;
    let lastTs = performance.now();

    const onResize = () => {
      if (!canvas) return;
      applyScale();
    };
    window.addEventListener('resize', onResize, { passive: true });

    const drawRibbon = (
      baseY: number,
      amp1: number,
      amp2: number,
      speed: number,
      lineW: number,
      color: string
    ) => {
      ctx.beginPath();
      ctx.lineWidth = lineW;
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      for (let x = 0; x <= cssW; x += 22) {
        const y =
          cssH * baseY +
          Math.sin(x * 0.0032 + t * speed) * amp1 +
          Math.cos(x * 0.0018 - t * 0.7) * amp2;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    const drawFrame = () => {
      ctx.clearRect(0, 0, cssW, cssH);
      drawRibbon(0.42, 48, 28, 1.0, 38, 'rgba(232, 108, 74, 0.34)');
      drawRibbon(0.55, 56, 26, -0.8, 32, 'rgba(245, 158, 11, 0.28)');
      drawRibbon(0.48, 62, 30, 0.9, 42, 'rgba(59, 130, 246, 0.24)');
    };

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      t += dt;
      drawFrame();
      animId = requestAnimationFrame(render);
    };

    if (prefersReduced) {
      drawFrame();
    } else {
      animId = requestAnimationFrame(render);
    }

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', onResize);
    };
  }, [visible]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none opacity-80"
    />
  );
};
