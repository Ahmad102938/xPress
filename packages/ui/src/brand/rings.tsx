/** Two large rings for any dark panel (parent: relative + overflow-hidden). */
export function Rings() {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className="absolute -top-32 -right-24 size-[26rem] rounded-full border border-white/10" />
      <span className="absolute -bottom-44 -left-24 size-[24rem] rounded-full border border-white/10" />
    </span>
  );
}
