import { useEffect } from 'react';

/**
 * Very small GSAP mount reveal. GSAP is imported on demand and every
 * animation lives inside gsap.context() for clean teardown.
 * Only transform and opacity are animated.
 */
export function useGsapReveal(ref, deps = []) {
  useEffect(() => {
    let ctx;
    let cancelled = false;
    import('gsap').then(({ gsap }) => {
      if (cancelled || !ref.current) return;
      ctx = gsap.context(() => {
        gsap.fromTo(
          '[data-reveal]',
          { opacity: 0, y: 8 },
          { opacity: 1, y: 0, duration: 0.32, stagger: 0.055, ease: 'power2.out', clearProps: 'transform,opacity' },
        );
      }, ref);
    }).catch(() => {});
    return () => {
      cancelled = true;
      ctx?.revert();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
