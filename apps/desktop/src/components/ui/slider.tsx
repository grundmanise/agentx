// shadcn/ui Slider (`pnpm dlx shadcn@latest add slider`), on our tokens: DESIGN.md §6 "Slider". It
// keeps shadcn's parts and their `data-slot` attributes and takes no `className`. It has one
// value, and its `children` stand over the track inside it, so what they draw shares the track's
// scale and is dragged with it. The name and the value's words go on the thumb, which has the focus.
import { Slider as SliderPrimitive } from "radix-ui";
import type { ReactNode } from "react";

const Slider = ({
  value,
  onValueChange,
  min,
  max,
  label,
  valueText,
  children,
}: {
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  /** Its accessible name. */
  label: string;
  /** The value in words, for a screen reader. */
  valueText: string;
  children?: ReactNode;
}) => (
  <SliderPrimitive.Root
    data-slot="slider"
    value={[value]}
    min={min}
    max={max}
    step={1}
    onValueChange={([next]) => {
      if (next !== undefined) {
        onValueChange(next);
      }
    }}
    className="relative flex w-full cursor-pointer touch-none flex-col select-none"
  >
    {children}
    <span className="relative flex h-4 w-full items-center">
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="bg-slider-track rounded-slider relative h-1 w-full grow overflow-hidden"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="bg-slider-fill absolute h-full"
        />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        data-slot="slider-thumb"
        aria-label={label}
        aria-valuetext={valueText}
        className="bg-slider-thumb rounded-slider-thumb focus-visible:outline-shell-focus-ring block size-4 flex-none cursor-grab outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid active:cursor-grabbing"
      />
    </span>
  </SliderPrimitive.Root>
);

export { Slider };
