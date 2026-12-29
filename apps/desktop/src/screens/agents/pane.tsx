import type { ReactNode, Ref } from "react";

/**
 * What of a tab scrolls, under what stays. Its rows are as wide as the tab and `px-3` in, so that
 * their text lines up with what is above them and their fill reaches past it.
 */
export const Pane = ({
  children,
  after,
  ref,
}: {
  children: ReactNode;
  /** A row that follows the others, in view while they scroll. */
  after?: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) => (
  <div className="-mx-3 flex min-h-0 flex-1 flex-col">
    <div ref={ref} className="min-h-0 overflow-y-auto overscroll-contain">
      {children}
    </div>
    {after}
  </div>
);

/** What a list says when it has nothing to show. */
export const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="type-secondary text-text-hint m-0 px-3 py-8">{children}</p>
);
