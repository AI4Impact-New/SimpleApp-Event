import type { ReactNode } from "react";

type ChoiceOptionProps = {
  selected?: boolean;
  onClick?: () => void;
  /** Optional second line under the label, e.g. "9am – 12pm". */
  description?: string;
  /** Show a leading radio dot. */
  indicator?: boolean;
  children: ReactNode;
};

/** Large single-select option. Selected = teal-tinted fill + teal border. */
export function ChoiceOption({ selected = false, onClick, description, indicator = false, children }: ChoiceOptionProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={`flex min-h-(--h-option) w-full cursor-pointer items-center gap-(--space-3) rounded-(--radius-xl) border px-(--space-5) text-left transition-colors duration-(--dur-base) ease-(--ease-out) ${description ? "py-(--space-3)" : ""} ${selected ? "border-(--teal-600) bg-(--surface-selected)" : "border-(--border-default) bg-(--surface-card) hover:border-(--border-strong)"}`}
    >
      {indicator ? (
        <span
          aria-hidden
          className={`flex size-(--space-4) shrink-0 items-center justify-center rounded-(--radius-pill) border ${selected ? "border-(--teal-600)" : "border-(--border-strong)"}`}
        >
          {selected ? <span className="size-(--space-2) rounded-(--radius-pill) bg-(--teal-600)" /> : null}
        </span>
      ) : null}
      <span className="flex min-w-0 flex-col gap-(--space-1)">
        <span className="text-(length:--fs-body) font-medium leading-none text-(--text-strong)">{children}</span>
        {description ? (
          <span className="text-(length:--fs-2xs) leading-none text-(--text-body)">{description}</span>
        ) : null}
      </span>
    </button>
  );
}
