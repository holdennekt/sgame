import { Change } from "@/types/pack_diff";

const changeTitle: Record<Change, string> = {
  added: "Added since published",
  edited: "Edited since published",
};

/** Small coloured dot next to an item that differs from the published pack. */
export function ChangeDot({
  change,
  detail,
  className = "",
}: {
  change?: Change;
  detail?: string;
  className?: string;
}) {
  if (!change) return null;
  const title = detail
    ? `${changeTitle[change]} (${detail})`
    : changeTitle[change];
  return (
    <span
      title={title}
      aria-label={title}
      className={`shrink-0 w-1.5 h-1.5 rounded-full ${
        change === "added" ? "bg-added" : "bg-edited"
      } ${className}`}
    />
  );
}

/** "Published: …" line under a field whose value differs from the published pack. */
export function PublishedHint({ value }: { value?: string }) {
  if (value === undefined) return null;
  return (
    <p
      className="text-[11px] leading-snug text-edited break-words line-clamp-3"
      title={value}
    >
      Published: {value === "" ? <em>empty</em> : value}
    </p>
  );
}

/** Struck-through, non-interactive row for something deleted since publishing. */
export function RemovedRow({
  label,
  className = "",
}: {
  label: string;
  className?: string;
}) {
  return (
    <p
      title="Removed since published"
      className={`text-xs text-danger/70 line-through truncate select-none ${className}`}
    >
      {label || <em>Unnamed</em>}
    </p>
  );
}
