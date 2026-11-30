import React from 'react';
import { motion, useScroll, useSpring, type HTMLMotionProps, type Transition } from 'motion/react';

/**
 * Android 17 / Material 3 Expressive spring physics presets.
 * Spatial springs carry slight organic bounce; snappy springs settle in <=200ms.
 */
export const M3_SPRING_SPATIAL: Transition = {
  type: 'spring',
  stiffness: 420,
  damping: 30,
  mass: 0.85,
};

export const M3_SPRING_SNAPPY: Transition = {
  type: 'spring',
  stiffness: 540,
  damping: 34,
  mass: 0.68,
};

export const M3_SPRING_GENTLE: Transition = {
  type: 'spring',
  stiffness: 320,
  damping: 29,
  mass: 0.9,
};

export const M3_SPRING_BOUNCY: Transition = {
  type: 'spring',
  stiffness: 460,
  damping: 22,
  mass: 0.78,
};

export const M3_SPRING_SHEET: Transition = {
  type: 'spring',
  stiffness: 380,
  damping: 34,
  mass: 0.9,
};

export const M3_EASE_STANDARD: [number, number, number, number] = [0.2, 0, 0, 1];
export const M3_EASE_EMPHASIZED_DECEL: [number, number, number, number] = [0.05, 0.7, 0.1, 1];

interface M3ScrollRevealProps extends HTMLMotionProps<'div'> {
  children: React.ReactNode;
  delay?: number;
  yOffset?: number;
  className?: string;
}

/**
 * Compositor-only scroll-triggered card/section reveal modeled on Android 17 list choreography.
 * Uses amount: 'some' & once: true so content is never trapped invisible on short/tall screens.
 */
export const M3ScrollReveal: React.FC<M3ScrollRevealProps> = ({
  children,
  delay = 0,
  yOffset = 14,
  className,
  ...rest
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: yOffset, scale: 0.988 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{
        ...M3_SPRING_GENTLE,
        delay: Math.min(delay, 0.24),
        opacity: { duration: 0.2, ease: M3_EASE_EMPHASIZED_DECEL, delay: Math.min(delay, 0.24) },
      }}
      className={className}
      {...rest}
    >
      {children}
    </motion.div>
  );
};

/**
 * Scroll-linked 2px spring-damped progress bar pinned to the bottom edge of the top header.
 */
export const M3ScrollProgressLine: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      aria-hidden="true"
      style={{ scaleX }}
      className="pointer-events-none absolute bottom-0 left-0 right-0 h-[2px] origin-left bg-[#1E5B45]/75 dark:bg-[#4CA683]/85"
    />
  );
};
