"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
import {
  ArrowRight,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  LogIn,
  MapPin,
  Pause,
  Play,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@acurexpress/ui";
import { Link } from "@/i18n/navigation";
import { BrandText } from "./brand-text";
import { TYPE_THEME, type LandingType } from "./type-theme";

export type HeroSlide = {
  key: LandingType;
  tab: string;
  /** Phones: a label that fits one line in the three-part switcher. */
  tabShort: string;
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
  const [noteLead, noteRest] = labels.note.split(" · ");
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
        TYPE_THEME[slide.key].gradient,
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

      <div className="relative mx-auto max-w-7xl px-4 pt-6 pb-22 sm:px-6 md:pt-9 md:pb-24">
        {/* Phones: shown as the title of the trust card below; here it stays the page heading for
            screen readers and search engines. */}
        <h1 className="sr-only max-w-3xl text-lg font-semibold text-white/90 sm:not-sr-only">
          <BrandText text={labels.identity} />
        </h1>

        {/* The three partner types (always visible) and, on wider screens, the slide controls. */}
        <div className="flex flex-wrap items-center justify-between gap-3 sm:mt-4">
          <div
            role="group"
            aria-label={labels.typesLabel}
            className="grid w-full grid-cols-3 rounded-2xl bg-white/10 p-1 ring-1 ring-white/20 sm:flex sm:w-auto sm:flex-wrap sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:ring-0"
          >
            {slides.map((s, i) => {
              const Icon = TYPE_THEME[s.key].icon;
              const current = i === index;
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={current}
                  onClick={() => go(i)}
                  className={cn(
                    "inline-flex min-h-11 min-w-0 items-center justify-center rounded-xl px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none sm:min-h-12 sm:gap-2 sm:px-4 sm:ring-1",
                    current
                      ? cn("bg-white sm:ring-white", TYPE_THEME[s.key].accent)
                      : "text-white hover:bg-white/10 sm:bg-white/10 sm:ring-white/25 sm:hover:bg-white/20",
                  )}
                >
                  <Icon aria-hidden="true" className="hidden size-4 shrink-0 sm:block" />
                  <span className="whitespace-nowrap sm:hidden">{s.tabShort}</span>
                  <span className="hidden text-center leading-tight sm:inline">{s.tab}</span>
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
        <div className="mt-9 grid md:mt-8">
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
                  {/* Phones: the selected type button right above already says this. */}
                  <p className="hidden items-center gap-2 rounded-full bg-white/12 px-3 py-1.5 text-sm font-semibold ring-1 ring-white/20 md:inline-flex">
                    <span aria-hidden="true" className="size-2 rounded-full bg-green-accent" />
                    {s.badge}
                  </p>
                  <h2 className="text-[1.875rem] leading-[1.2] font-extrabold tracking-tight text-balance text-white sm:text-4xl sm:leading-[1.15] md:mt-4 xl:text-[2.75rem]">
                    {s.title}
                  </h2>
                  <p className="mt-4 max-w-xl text-base text-white/90 sm:text-lg md:mt-3">
                    <BrandText text={s.body} />
                  </p>
                  <div className="mt-8 grid gap-3 sm:flex sm:flex-wrap md:mt-6">
                    <Link
                      href={s.href}
                      className={cn(
                        "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 font-semibold shadow-sm hover:bg-tint-blue focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:outline-none md:px-4 lg:px-6",
                        TYPE_THEME[s.key].accent,
                      )}
                    >
                      {s.cta}
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                    {/* Phones: Login is in the sticky header, so it is not repeated here. */}
                    <Link
                      href="/login"
                      className="hidden min-h-12 items-center justify-center gap-2 rounded-xl border border-white/60 px-6 font-semibold text-white hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none md:inline-flex md:px-4 lg:px-6"
                    >
                      <LogIn aria-hidden="true" className="size-4" />
                      {labels.login}
                    </Link>
                  </div>
                  <p className="mt-4 flex items-start justify-center gap-2 text-sm text-white/90 sm:justify-start">
                    <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>
                      {noteLead}
                      {/* Phones: one line; "What you will need" below covers the documents. */}
                      {noteRest && <span className="hidden sm:inline"> · {noteRest}</span>}
                    </span>
                  </p>
                </div>
                <Illustration slide={s} labels={labels} />
              </div>
            );
          })}
        </div>

        <Controls
          className="mt-6 justify-center md:hidden"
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

/**
 * Slide controls. Phones show the position and the pause button only (WCAG 2.2.2): the type buttons
 * and swiping already change the slide.
 */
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
    "size-11 items-center justify-center rounded-full md:bg-white/10 md:ring-1 md:ring-white/25 hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? labels.pause : labels.play}
        className={cn("order-last inline-flex md:order-none", button)}
      >
        {playing ? (
          <Pause aria-hidden="true" className="size-4" />
        ) : (
          <Play aria-hidden="true" className="size-4" />
        )}
      </button>
      <button
        type="button"
        onClick={onPrev}
        aria-label={labels.prev}
        className={cn("hidden md:inline-flex", button)}
      >
        <ChevronLeft aria-hidden="true" className="size-5" />
      </button>
      <ol aria-hidden="true" className="flex items-center gap-1.5 md:px-1">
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
      <button
        type="button"
        onClick={onNext}
        aria-label={labels.next}
        className={cn("hidden md:inline-flex", button)}
      >
        <ChevronRight aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}

/** Decorative phone mock-up per partner type. Labelled "Illustration only" for sighted users. */
function Illustration({ slide, labels }: { slide: HeroSlide; labels: HeroLabels }) {
  const Icon = TYPE_THEME[slide.key].icon;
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
                TYPE_THEME[slide.key].accent,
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
