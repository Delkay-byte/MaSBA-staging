import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useTutorial } from './hooks';

const CARD_WIDTH = 380;
const MARGIN = 14;
const MAX_ATTEMPTS = 24;
const ATTEMPT_MS = 75;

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

  const targetElement = useCallback(() => {
    if (!step?.target) return null;
    const element = document.querySelector<HTMLElement>(step.target);
    if (!element) return null;
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') return null;
    const box = element.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return null;
    return element;
  }, [step]);

  const locate = useCallback(() => {
    if (!step?.target) {
      setRect(null);
      setMissing(false);
      return;
    }
    const element = targetElement();
    if (!element) {
      setRect(null);
      setMissing(true);
      return;
    }
    setMissing(false);
    setRect(element.getBoundingClientRect());
  }, [step, targetElement]);

  const reveal = useCallback((element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    const isMobile = window.innerWidth <= 640;
    const topInset = 76;
    const bottomInset = isMobile && card ? Math.max(16, window.innerHeight - card.top + 16) : 32;
    let delta = 0;
    if (box.top < topInset) delta = box.top - topInset - 12;
    else if (box.bottom > window.innerHeight - bottomInset) {
      delta = box.bottom - (window.innerHeight - bottomInset) + 12;
    }
    if (Math.abs(delta) > 2) window.scrollBy({ top: delta, behavior: 'auto' });
  }, []);

  // Navigate first, then wait for the new page and its target to exist before
  // measuring. A target inside a collapsed mobile area is treated as missing
  // until it becomes visible, so the overlay never highlights a stale element.
  useEffect(() => {
    if (!active || !step) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (step.route && step.route !== location.pathname) navigate(step.route);
    let attempts = 0;
    const attempt = () => {
      if (cancelled) return;
      const element = step.target ? targetElement() : null;
      if (step.target && !element && attempts < MAX_ATTEMPTS) {
        attempts += 1;
        timer = setTimeout(attempt, ATTEMPT_MS);
        return;
      }
      if (element) reveal(element);
      locate();
    };
    timer = setTimeout(attempt, 40);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, step, stepIndex, location.pathname, navigate, targetElement, reveal, locate]);

  useEffect(() => {
    const update = () => locate();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [locate]);

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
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
    const cardHeight = cardRef.current?.offsetHeight ?? 230;
    const below = rect.bottom + MARGIN;
    const above = rect.top - MARGIN - cardHeight;
    const top =
      below + cardHeight < viewportHeight
        ? below
        : above > MARGIN
          ? above
          : Math.max(MARGIN, viewportHeight - cardHeight - MARGIN);
    const left = Math.min(
      Math.max(MARGIN, rect.left + rect.width / 2 - width / 2),
      Math.max(MARGIN, viewportWidth - width - MARGIN),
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
          data-tour-highlight={step.target ?? undefined}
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
        {missing ? (
          <p className="tutorial-fallback" id="tutorial-fallback">
            {step.fallback ??
              'This control is not visible right now. Continue to the next step, skip the guide or close it.'}
          </p>
        ) : null}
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
              {stepIndex === active.steps.length - 1 ? 'Finish' : missing ? 'Continue' : 'Next'}{' '}
              <ArrowRight size={14} />
            </button>
          </span>
        </div>
      </div>
    </>
  );
}
