import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useTutorial } from './hooks';

const CARD_WIDTH = 380;
const MARGIN = 14;

interface Placement {
  top: number;
  left: number;
  width: number;
}

export function TutorialOverlay() {
  const { active, stepIndex, next, previous, close, skip } = useTutorial();
  const navigate = useNavigate();
  const location = useLocation();
  const cardRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [missing, setMissing] = useState(false);
  const step = active?.steps[stepIndex];

  const locate = useCallback(() => {
    if (!step?.target) {
      setRect(null);
      setMissing(false);
      return;
    }
    const element = document.querySelector(step.target);
    if (!element) {
      setRect(null);
      setMissing(true);
      return;
    }
    setMissing(false);
    const box = element.getBoundingClientRect();
    const offscreen = box.top < 8 || box.bottom > window.innerHeight - 8;
    if (offscreen) element.scrollIntoView({ block: 'center', behavior: 'auto' });
    setRect(element.getBoundingClientRect());
  }, [step]);

  useEffect(() => {
    if (step?.route && step.route !== location.pathname) {
      navigate(step.route);
    }
    // The route may need a render before the target exists.
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      attempts += 1;
      const element = step?.target ? document.querySelector(step.target) : null;
      if (!element && attempts < 8 && step?.target) {
        timer = setTimeout(attempt, 120);
        return;
      }
      locate();
    };
    timer = setTimeout(attempt, 60);
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [step, stepIndex, location.pathname, navigate, locate]);

  useEffect(() => {
    window.addEventListener('resize', locate);
    window.addEventListener('scroll', locate, true);
    return () => {
      window.removeEventListener('resize', locate);
      window.removeEventListener('scroll', locate, true);
    };
  }, [locate]);

  useEffect(() => {
    cardRef.current?.focus();
  }, [stepIndex]);

  const placement = useMemo<Placement>(() => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(CARD_WIDTH, viewportWidth - MARGIN * 2);
    if (!rect) {
      return {
        top: Math.max(MARGIN, viewportHeight / 2 - 140),
        left: (viewportWidth - width) / 2,
        width,
      };
    }
    const below = rect.bottom + MARGIN;
    const above = rect.top - MARGIN;
    const estimatedHeight = 230;
    const top =
      below + estimatedHeight < viewportHeight
        ? below
        : above - estimatedHeight > 0
          ? above - estimatedHeight
          : viewportHeight - estimatedHeight - MARGIN;
    const left = Math.min(
      Math.max(MARGIN, rect.left + rect.width / 2 - width / 2),
      viewportWidth - width - MARGIN,
    );
    return { top, left, width };
  }, [rect]);

  if (!active || !step) return null;

  return (
    <>
      {rect ? (
        <div
          className="tutorial-spotlight"
          aria-hidden="true"
          style={{
            top: Math.max(0, rect.top - 6),
            left: Math.max(0, rect.left - 6),
            width: rect.width + 12,
            height: rect.height + 12,
          }}
        />
      ) : null}
      <div
        ref={cardRef}
        className="tutorial-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tutorial-title"
        aria-live="polite"
        tabIndex={-1}
        style={{ top: placement.top, left: placement.left, width: placement.width }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') close();
          if (event.key === 'ArrowRight') next();
          if (event.key === 'ArrowLeft') previous();
        }}
      >
        <div className="tutorial-head">
          <span className="tutorial-progress">
            {active.title} · Step {stepIndex + 1} of {active.steps.length}
          </span>
          <button
            className="tutorial-close"
            onClick={close}
            type="button"
            aria-label="Close tutorial"
          >
            <X size={15} />
          </button>
        </div>
        <h2 id="tutorial-title">{step.title}</h2>
        <p>{step.body}</p>
        {missing && step.fallback ? <p className="tutorial-fallback">{step.fallback}</p> : null}
        <div className="tutorial-actions">
          <button className="btn btn-ghost btn-sm" onClick={skip} type="button">
            Skip tutorial
          </button>
          <span className="row">
            <button
              className="btn btn-sm"
              onClick={previous}
              disabled={stepIndex === 0}
              type="button"
            >
              <ArrowLeft size={14} /> Previous
            </button>
            <button className="btn btn-primary btn-sm" onClick={next} type="button">
              {stepIndex === active.steps.length - 1 ? 'Finish' : 'Next'} <ArrowRight size={14} />
            </button>
          </span>
        </div>
      </div>
    </>
  );
}
