import type { ReactNode, Ref } from "react";

/**
 * What of a tab scrolls, under what stays. Its rows are as wide as the tab and `px-3` in, so that
 * their text lines up with what is above them and their fill reaches past it.
 */
export const Pane = ({
  children,
  ref,
}: {
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
}) => (
  <div
    ref={ref}
    className="-mx-3 min-h-0 flex-1 scroll-pb-12 overflow-y-auto overscroll-contain"
  >
    {children}
  </div>
);

/** What a list says when it has nothing to show. */
export const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="type-secondary text-text-hint m-0 px-3 py-8">{children}</p>
);
