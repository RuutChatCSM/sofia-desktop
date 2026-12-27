/** @jsxImportSource react */
// The composer's thinking control: how much reasoning the model spends before
// it answers. The model catalog decides which levels exist (reasoning effort,
// extended thinking, reasoning budget); this only presents them as a range, so
// a level the model cannot honour is never offered.
import { useId, useMemo, useState } from "react";
import { Brain } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type ThinkingOption = { value: string | null; label: string; description?: string };

type ThinkingControlProps = {
  value: string | null;
  options: ThinkingOption[] | undefined;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  /** Tighter chrome for the floating dock's composer. */
  compact?: boolean;
  className?: string;
};

/** Levels only: "provider default" style entries without a value are not a step on the range. */
export function thinkingLevels(options: ThinkingOption[] | undefined): ThinkingOption[] {
  return (options ?? []).filter((option): option is ThinkingOption & { value: string } => typeof option.value === "string" && option.value.length > 0);
}

function LevelMeter(props: { index: number; count: number }) {
  const bars = Math.min(4, Math.max(2, props.count));
  // Spread the selected index over the visible bars so 3- and 6-level models
  // read the same way: lowest = one bar, highest = all bars.
  const filled = props.count <= 1 ? bars : Math.max(1, Math.round(((props.index + 1) / props.count) * bars));
  return (
    <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
      {Array.from({ length: bars }, (_, bar) => (
        <span
          key={bar}
          className={cn(
            "w-[3px] rounded-full transition-colors",
            bar < filled ? "bg-current" : "bg-current opacity-25",
          )}
          style={{ height: `${5 + (bar * 7) / Math.max(1, bars - 1)}px` }}
        />
      ))}
    </span>
  );
}

export function ThinkingControl(props: ThinkingControlProps) {
  const levels = useMemo(() => thinkingLevels(props.options), [props.options]);
  const [open, setOpen] = useState(false);
  const sliderId = useId();
  const selectedIndex = Math.max(0, levels.findIndex((option) => option.value === props.value));
  const selected = levels[selectedIndex];

  // One level is not a choice; models without levels decide for themselves.
  if (levels.length < 2 || !selected) return null;

  const choose = (index: number) => {
    const next = levels[Math.min(levels.length - 1, Math.max(0, index))];
    if (next && next.value !== props.value) props.onChange(next.value);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        disabled={props.disabled}
        aria-label={`Thinking: ${selected.label}. Change how much the model reasons.`}
        title={props.disabled ? "Thinking can change once the current turn finishes" : `Thinking: ${selected.label}`}
        data-thinking-control=""
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-full text-xs font-medium text-gray-11 transition-colors hover:bg-gray-3 hover:text-gray-12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-7 disabled:cursor-not-allowed disabled:opacity-50 data-[popup-open]:bg-gray-3 data-[popup-open]:text-gray-12",
          props.compact ? "h-6 px-1.5" : "h-8 px-2.5",
          props.className,
        )}
      >
        <Brain className={props.compact ? "size-3.5" : "size-4"} aria-hidden="true" />
        <LevelMeter index={selectedIndex} count={levels.length} />
        <span className={cn("max-w-24 truncate", props.compact && "sr-only")}>{selected.label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={8} className="w-80 gap-3 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={sliderId} className="text-[13px] font-semibold text-gray-12">Thinking</label>
          <span className="text-xs font-medium text-gray-11" aria-live="polite">{selected.label}</span>
        </div>
        <input
          id={sliderId}
          type="range"
          min={0}
          max={levels.length - 1}
          step={1}
          value={selectedIndex}
          aria-valuetext={selected.label}
          onChange={(event) => choose(Number(event.currentTarget.value))}
          className="sofia-thinking-range w-full"
          style={{ ["--thinking-fill" as string]: `${(selectedIndex / (levels.length - 1)) * 100}%` }}
        />
        <div className="-mt-1 flex justify-between gap-1" role="group" aria-label="Thinking levels">
          {levels.map((option, index) => (
            <button
              key={option.value}
              type="button"
              onClick={() => choose(index)}
              aria-pressed={index === selectedIndex}
              className={cn(
                "min-w-0 truncate rounded-md px-1 py-0.5 text-[11px] transition-colors hover:bg-gray-3",
                index === selectedIndex ? "font-semibold text-gray-12" : "text-gray-10",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        {selected.description ? (
          <p className="text-xs leading-relaxed text-gray-11">{selected.description}</p>
        ) : null}
        <p className="text-[11px] text-gray-10">
          Higher levels answer more carefully but take longer. Applies from your next message.
        </p>
      </PopoverContent>
    </Popover>
  );
}
