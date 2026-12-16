import { useLayoutEffect, useRef, useState } from "react";

import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { Button } from "#/components/ui/button.tsx";
import { cn } from "#/lib/utils.ts";

/**
 * The detail pane's description, at most three lines. A longer one ends its third line with See
 * more, which shows it whole; it stays whole until another skill opens.
 */
export const SkillDescription = ({ text }: { text: string }) => {
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const box = useRef<HTMLParagraphElement>(null);
  const more = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = box.current;
    const sizes = new ResizeObserver(() => {
      if (element === null) {
        return;
      }
      const button = more.current;
      button?.style.setProperty("display", "none");
      setClamped(element.scrollHeight > element.clientHeight);
      button?.style.removeProperty("display");
    });
    if (!expanded && element !== null) {
      sizes.observe(element);
    }
    return () => {
      sizes.disconnect();
    };
  }, [expanded]);

  return (
    <p
      ref={box}
      className={cn(
        "type-detail-desc text-text-muted m-0 text-pretty select-text",
        !expanded && "max-h-detail-desc overflow-hidden"
      )}
    >
      {!expanded && clamped && (
        <>
          <span aria-hidden className="h-detail-desc-more float-right" />
          <span ref={more} className="float-right clear-both select-none">
            {"… "}
            <Button
              variant="accent"
              size="inline"
              track="skill-detail.see-more"
              onClick={() => {
                setExpanded(true);
              }}
            >
              See more
            </Button>
          </span>
        </>
      )}
      <InlineMarkdown text={text} />
    </p>
  );
};
