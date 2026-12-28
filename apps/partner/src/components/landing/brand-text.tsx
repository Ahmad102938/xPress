/** Keeps "A-CureXpress" on one line: browsers may otherwise break it after the hyphen. */
export function BrandText({ text }: { text: string }) {
  return text.split(/(A-CureXpress)/).map((part, i) =>
    part === "A-CureXpress" ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
