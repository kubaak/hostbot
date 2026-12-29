import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AnimatePresence,
  m,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import type { CoordinatorBooking } from '@/api/types';
import { Button } from '@/components/ui/button';
import { formatStay } from '@/lib/dates';
import { strings } from '@/locales';
import { CoordinatorLeadGuestEditor } from './CoordinatorLeadGuestEditor';
import { GuestLinkPanel, GuestList } from './CoordinatorSections';

const text = strings.coordinator.wizard;

type Step = 'intro' | 'lead' | 'choice' | 'guests' | 'link' | 'done';
type Direction = 'forward' | 'back';

/** Forward slides in from the right and out to the left; Back the reverse. */
const OFFSET = 32;
const slide: Variants = {
  enter: (direction: Direction) => ({
    opacity: 0,
    x: direction === 'forward' ? OFFSET : -OFFSET,
  }),
  center: { opacity: 1, x: 0 },
  exit: (direction: Direction) => ({
    opacity: 0,
    x: direction === 'forward' ? -OFFSET : OFFSET,
  }),
};
const STEP_TRANSITION = { duration: 0.2, ease: 'easeOut' } as const;

/** Places the guest count leaves for extra guests: the lead guest takes one. */
const remainingPlaces = (booking: CoordinatorBooking) =>
  booking.guestCount - 1 - booking.guestRegistrations.length;

/**
 * The coordinator's first visit, one step at a time: why the details are
 * needed, their own registration, then the rest of the group. Registering
 * some guests by hand comes before the guest link, so the link can't take
 * the places meant for them first. Steps are component state only: a reload
 * starts over from what the booking says.
 */
export function CoordinatorWizard({
  booking,
  onFinish,
}: {
  booking: CoordinatorBooking;
  /** Leaves the wizard for the overview. */
  onFinish: () => void;
}) {
  // Earlier steps, for Back.
  const [history, setHistory] = useState<Step[]>([]);
  const [step, setStep] = useState<Step>('intro');
  const remaining = remainingPlaces(booking);

  const [direction, setDirection] = useState<Direction>('forward');
  // The page heading keeps focus on arrival; after that, each new step's
  // heading takes it once the step has mounted.
  const [navigated, setNavigated] = useState(false);

  const go = (next: Step) => {
    setNavigated(true);
    setDirection('forward');
    setHistory((previous) => [...previous, step]);
    setStep(next);
  };
  const back = () => {
    setNavigated(true);
    setDirection('back');
    setStep(history.at(-1) ?? 'intro');
    setHistory((previous) => previous.slice(0, -1));
  };
  // With no place left, the guest link can't add anyone.
  const goOrFinish = (next: Step) => go(remaining > 0 ? next : 'done');
  const backButton = history.length > 0 && (
    <Button variant="secondary" onClick={back}>
      {text.back}
    </Button>
  );

  const content = (() => {
    switch (step) {
      case 'intro':
        return (
          <WizardStep title={text.introTitle}>
            <p>{text.introLaw}</p>
            <p>
              {text.introStay(
                booking.accommodationName,
                formatStay(booking.checkIn, booking.checkOut),
                booking.guestCount,
              )}
            </p>
            <p>{text.introSteps(booking.guestCount)}</p>
            <p className="text-sm text-stone-600">{text.introPrivacy}</p>
            <p className="text-sm text-stone-600">{text.introDeadline}</p>
            <Actions>
              <Button onClick={() => go('lead')}>{text.start}</Button>
            </Actions>
          </WizardStep>
        );

      case 'lead': {
        const saved = booking.leadGuest.status === 'submitted';
        return (
          <WizardStep title={text.leadTitle}>
            <p className="text-sm text-stone-600">{text.leadDescription}</p>
            <CoordinatorLeadGuestEditor bookingId={booking.bookingId} />
            {!saved && (
              <p className="text-sm text-stone-600">{text.leadRequired}</p>
            )}
            <Actions>
              {backButton}
              <Button disabled={!saved} onClick={() => goOrFinish('choice')}>
                {text.continue}
              </Button>
            </Actions>
          </WizardStep>
        );
      }

      case 'choice':
        return (
          <WizardStep title={text.choiceTitle}>
            <p className="font-medium">{text.remaining(remaining)}</p>
            <p>{text.choiceDescription}</p>
            <p className="text-sm text-stone-600">{text.choiceMixed}</p>
            <Actions>
              {backButton}
              <Button variant="secondary" onClick={() => go('guests')}>
                {text.registerSome}
              </Button>
              <Button onClick={() => go('link')}>{text.shareOnly}</Button>
            </Actions>
          </WizardStep>
        );

      case 'guests':
        return (
          <WizardStep title={text.guestsTitle}>
            <p className="text-sm text-stone-600">{text.guestsDescription}</p>
            <GuestList booking={booking} />
            <Actions>
              {backButton}
              <Button onClick={() => goOrFinish('link')}>
                {text.continue}
              </Button>
            </Actions>
          </WizardStep>
        );

      case 'link':
        return (
          <>
            <WizardStep title={text.linkTitle}>
              <p className="font-medium">{text.remaining(remaining)}</p>
              <p className="text-sm text-stone-600">{text.linkDescription}</p>
            </WizardStep>
            <GuestLinkPanel booking={booking} />
            <Actions>
              {backButton}
              <Button onClick={onFinish}>{text.finish}</Button>
            </Actions>
          </>
        );

      case 'done':
        return (
          <WizardStep title={text.doneTitle}>
            <DoneCheck />
            <p>{text.doneDescription}</p>
            <Actions>
              {backButton}
              <Button onClick={onFinish}>{text.toOverview}</Button>
            </Actions>
          </WizardStep>
        );
    }
  })();

  return (
    <SmoothHeight>
      {/* `wait`: the old step leaves before the new one enters, so the two
          never share the heading's id. */}
      <AnimatePresence mode="wait" initial={false} custom={direction}>
        <StepFrame key={step} direction={direction} focus={navigated}>
          {content}
        </StepFrame>
      </AnimatePresence>
    </SmoothHeight>
  );
}

/** One step's content, sliding in and out. */
function StepFrame({
  direction,
  focus,
  children,
}: {
  direction: Direction;
  /** Moves focus to the step's heading on mount. */
  focus: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    if (focus) document.getElementById(WIZARD_TITLE_ID)?.focus();
    // Once, when the step enters; later renders keep the user's focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <m.div
      custom={direction}
      variants={slide}
      initial="enter"
      animate="center"
      exit="exit"
      transition={STEP_TRANSITION}
      className="flex flex-col gap-6"
    >
      {children}
    </m.div>
  );
}

/**
 * Eases the page below between steps of different heights, and as a step
 * grows or shrinks (a form error, an added guest). Clips only while
 * resizing, so the cards' shadows and focus rings show otherwise.
 */
function SmoothHeight({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | 'auto'>('auto');
  const [resizing, setResizing] = useState(false);
  const reduceMotion = useReducedMotion();

  useLayoutEffect(() => {
    const element = inner.current;
    // Missing in jsdom: the height just stays automatic.
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setHeight(entry.borderBoxSize[0]?.blockSize ?? element.offsetHeight),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <m.div
      initial={false}
      animate={{ height }}
      transition={reduceMotion ? { duration: 0 } : STEP_TRANSITION}
      onAnimationStart={() => setResizing(true)}
      onAnimationComplete={() => setResizing(false)}
      className={resizing ? 'overflow-hidden' : undefined}
    >
      <div ref={inner}>{children}</div>
    </m.div>
  );
}

const WIZARD_TITLE_ID = 'coordinator-wizard-title';

function WizardStep({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={WIZARD_TITLE_ID}
      className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id={WIZARD_TITLE_ID} tabIndex={-1} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A circle that pops in, then a check that draws itself. */
function DoneCheck() {
  return (
    <m.svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      className="size-12 text-primary"
      initial={{ scale: 0.5, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 400, damping: 18 }}
    >
      <circle cx="24" cy="24" r="22" className="fill-primary-subtle" />
      <m.path
        d="M14 25l7 7 13-15"
        fill="none"
        stroke="currentColor"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ delay: 0.15, duration: 0.35, ease: 'easeOut' }}
      />
    </m.svg>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
      {children}
    </div>
  );
}
