import type { ReactNode } from 'react';
import { LazyMotion, MotionConfig } from 'motion/react';

const loadFeatures = () =>
  import('@/lib/motion-features').then((module) => module.default);

/**
 * Animation for `m.*` components below it. `strict` rejects the full-size
 * `motion.*` components, which would bundle every feature. Users who prefer
 * reduced motion get no movement, only fades.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
