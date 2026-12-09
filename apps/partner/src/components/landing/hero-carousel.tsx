"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  ChevronLeft,
  ChevronRight,
  LogIn,
  MapPin,
  Pause,
  Play,
  ShieldCheck,
  Stethoscope,
  Store,
} from "lucide-react";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";

export type HeroSlide = {
  key: "shop" | "clinic" | "doctor";
  tab: string;
  badge: string;
  title: string;
  body: string;
  cta: string;
  href: string;
  mockName: string;
  mockChip: string;
  mockAction: string;
};

export type HeroLabels = {
  identity: string;
  typesLabel: string;
  carouselLabel: string;
  slideOf: string; // contains {n} and {total}
  pause: string;
  play: string;
  prev: string;
  next: string;
  login: string;
  note: string;
  reviewed: string;
  nearby: string;
  illustration: string;
};

const ICONS = { shop: Store, clinic: Building2, doctor: Stethoscope } as const;
/** Each background keeps white text at 4.5:1 or better. */
const BACKGROUNDS = {
  shop: "from-[#0b4d2a] via-[#12703a] to-brand-green",
  clinic: "from-deep-blue via-[#0b3bc4] to-brand-blue",
  doctor: "from-[#0b3a4a] via-[#0f5f6e] to-[#0f766e]",
} as const;
const ACCENTS = {
  shop: "text-[#0b4d2a]",
  clinic: "text-deep-blue",
  doctor: "text-[#0b3a4a]",
} as const;
const INTERVAL_MS = 7000;

/**
 * Landing hero as a carousel: one slide per partner type, with the three type buttons always
 * visible. Auto-advance only when the visitor has not asked for reduced motion, pauses on hover and
 * keyboard focus, and has a visible pause button (WCAG 2.2.2). Swipe on touch screens.
 */
export function HeroCarousel({ slides, labels }: { slides: HeroSlide[]; labels: HeroLabels }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const touchX = useRef<number | null>(null);
  const slide = slides[index] ?? slides[0]!; // background colour follows the active slide
  const go = (next: number) => setIndex((next + slides.length) % slides.length);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const auto = playing && !hovering && !focused && !reducedMotion;
  useEffect(() => {
    if (!auto) return;
    const timer = window.setTimeout(() => setIndex((i) => (i + 1) % slides.length), INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [auto, index, slides.length]);

  const onTouchStart = (event: TouchEvent) => {
    touchX.current = event.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const start = touchX.current;
    const end = event.changedTouches[0]?.clientX;
    touchX.current = null;
    if (start === null || end === undefined || Math.abs(end - start) < 50) return;
    go(end < start ? index + 1 : index - 1);
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={labels.carouselLabel}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className={cn(
        "relative overflow-hidden bg-gradient-to-br text-white transition-colors duration-700 motion-reduce:transition-none",
        BACKGROUNDS[slide.key],
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -right-32 size-[32rem] rounded-full border border-white/10"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-40 -left-24 size-[26rem] rounded-full border border-white/10"
      />

      <div className="relative mx-auto max-w-7xl px-4 pt-7 pb-20 sm:px-6 md:pt-9 md:pb-24">
        <h1 className="max-w-3xl text-base font-semibold text-white/90 sm:text-lg">
          {labels.identity}
        </h1>

        {/* The three partner types (always visible) and, on wider screens, the slide controls. */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label={labels.typesLabel}
            className="grid w-full grid-cols-3 gap-2 sm:flex sm:w-auto sm:flex-wrap"
          >
            {slides.map((s, i) => {
              const Icon = ICONS[s.key];
              const current = i === index;
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={current}
                  onClick={() => go(i)}
                  className={cn(
                    "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold ring-1 transition-colors focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:px-4",
                    current
                      ? cn("bg-white ring-white", ACCENTS[s.key])
                      : "bg-white/10 text-white ring-white/25 hover:bg-white/20",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0" />
                  <span className="text-center leading-tight">{s.tab}</span>
                </button>
              );
            })}
          </div>
          <Controls
            className="hidden md:flex"
            playing={playing}
            onToggle={() => setPlaying((p) => !p)}
            onPrev={() => go(index - 1)}
            onNext={() => go(index + 1)}
            index={index}
            count={slides.length}
            labels={labels}
          />
        </div>

        {/* Every slide sits in the same grid cell, so the hero keeps the height of the tallest slide
            and the page never jumps. Hidden slides are inert (not focusable, not read out). */}
        <div className="mt-6 grid md:mt-8">
          {slides.map((s, i) => {
            const active = i === index;
            return (
              <div
                key={s.key}
                role="group"
                aria-roledescription="slide"
                aria-label={labels.slideOf
                  .replace("{n}", String(i + 1))
                  .replace("{total}", String(slides.length))}
                aria-hidden={!active}
                inert={!active}
                className={cn(
                  "col-start-1 row-start-1 grid items-center gap-8 transition-opacity duration-500 motion-reduce:transition-none md:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12",
                  active ? "opacity-100" : "pointer-events-none opacity-0",
                )}
              >
                <div>
                  <p className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/20">
                    <span aria-hidden="true" className="size-2 rounded-full bg-green-accent" />
                    {s.badge}
                  </p>
                  <h2 className="mt-4 text-[1.75rem] leading-[1.15] font-extrabold tracking-tight text-white sm:text-4xl xl:text-[2.75rem]">
                    {s.title}
                  </h2>
                  <p className="mt-3 max-w-xl text-base text-white/90 sm:text-lg">{s.body}</p>
                  <div className="mt-6 grid gap-3 sm:flex">
                    <Link
                      href={s.href}
                      className={cn(
                        "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 font-semibold shadow-sm hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:outline-none",
                        ACCENTS[s.key],
                      )}
                    >
                      {s.cta}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                    <Link
                      href="/login"
                      className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/60 px-6 font-semibold text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
                    >
                      <LogIn aria-hidden="true" className="size-4" />
                      {labels.login}
                    </Link>
                  </div>
                  <p className="mt-4 inline-flex items-center gap-2 text-sm text-white/90">
                    <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                    {labels.note}
                  </p>
                </div>
                <Illustration slide={s} labels={labels} />
              </div>
            );
          })}
        </div>

        <Controls
          className="mt-6 md:hidden"
          playing={playing}
          onToggle={() => setPlaying((p) => !p)}
          onPrev={() => go(index - 1)}
          onNext={() => go(index + 1)}
          index={index}
          count={slides.length}
          labels={labels}
        />
      </div>
    </section>
  );
}

function Controls({
  className,
  playing,
  onToggle,
  onPrev,
  onNext,
  index,
  count,
  labels,
}: {
  className?: string;
  playing: boolean;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  index: number;
  count: number;
  labels: HeroLabels;
}) {
  const button =
    "inline-flex size-11 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/25 hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? labels.pause : labels.play}
        className={button}
      >
        {playing ? (
          <Pause aria-hidden="true" className="size-4" />
        ) : (
          <Play aria-hidden="true" className="size-4" />
        )}
      </button>
      <button type="button" onClick={onPrev} aria-label={labels.prev} className={button}>
        <ChevronLeft aria-hidden="true" className="size-5" />
      </button>
      <ol aria-hidden="true" className="flex items-center gap-1.5 px-1">
        {Array.from({ length: count }, (_, i) => (
          <li
            key={i}
            className={cn(
              "h-2 rounded-full transition-all motion-reduce:transition-none",
              i === index ? "w-7 bg-white" : "w-2 bg-white/40",
            )}
          />
        ))}
      </ol>
      <button type="button" onClick={onNext} aria-label={labels.next} className={button}>
        <ChevronRight aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}

/** Decorative phone mock-up per partner type. Labelled "Illustration only" for sighted users. */
function Illustration({ slide, labels }: { slide: HeroSlide; labels: HeroLabels }) {
  const Icon = ICONS[slide.key];
  return (
    <div aria-hidden="true" className="relative mx-auto hidden w-full max-w-sm md:block">
      <div className="relative rounded-[2rem] bg-white/10 p-5 ring-1 ring-white/20 backdrop-blur-sm">
        <svg viewBox="0 0 320 220" className="absolute inset-0 size-full opacity-40">
          <path
            d="M0 70 H320 M0 150 H320 M90 0 V220 M230 0 V220"
            stroke="white"
            strokeWidth="10"
            strokeLinecap="round"
            opacity="0.35"
          />
          <path
            d="M40 30 C 120 60, 160 10, 280 50"
            stroke="white"
            strokeWidth="2"
            strokeDasharray="4 6"
            fill="none"
          />
        </svg>
        <span className="absolute top-5 left-6 inline-flex size-9 items-center justify-center rounded-full bg-white text-brand-blue shadow">
          <MapPin className="size-5" />
        </span>
        <div className="relative mx-auto w-56 rounded-[1.75rem] border-[6px] border-ink bg-panel p-4 text-ink shadow-2xl">
          <div className="mx-auto h-1.5 w-12 rounded-full bg-line" />
          <div className="mt-4 flex items-center gap-2">
            <span
              className={cn(
                "inline-flex size-9 items-center justify-center rounded-xl bg-tint-blue",
                ACCENTS[slide.key],
              )}
            >
              <Icon className="size-5" />
            </span>
            <span className="rounded-full bg-tint-green px-2 py-0.5 text-[10px] font-bold text-green-ink">
              {slide.mockChip}
            </span>
          </div>
          <p className="mt-3 text-sm font-bold">{slide.mockName}</p>
          <p className="mt-0.5 text-[11px] text-body">{labels.nearby}</p>
          <div className="mt-3 rounded-lg bg-brand-green py-2 text-center text-xs font-bold text-white">
            {slide.mockAction}
          </div>
          <p className="mt-2 text-center text-[10px] text-muted">{labels.illustration}</p>
        </div>
        <span className="absolute right-3 bottom-10 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-green-ink shadow-lg sm:-right-4">
          <BadgeCheck className="size-4" />
          {labels.reviewed}
        </span>
      </div>
    </div>
  );
}
