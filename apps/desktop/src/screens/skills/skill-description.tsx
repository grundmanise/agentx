import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { InlineMarkdown } from "#/components/inline-markdown.tsx";
import { Button } from "#/components/ui/button.tsx";
import { markdownText } from "#/lib/inline-markdown.ts";
import { cn } from "#/lib/utils.ts";

/**
 * The detail pane's description, at most three lines. A longer one is cut where "… See more" just
 * fits at the end of the third line; See more shows it whole until another skill opens.
 */
export const SkillDescription = ({ text }: { text: string }) => {
  const [expanded, setExpanded] = useState(false);
  const [length, setLength] = useState<number>();
  const box = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const element = box.current;
    const total = markdownText(text).length;
    let width = -1;
    const show = (next?: number) => {
      flushSync(() => {
        setLength(next);
      });
    };
    const overflows = () =>
      element !== null && element.scrollHeight > element.clientHeight;
    const fit = () => {
      if (element === null || element.clientWidth === width) {
        return;
      }
      ({ clientWidth: width } = element);
      show();
      if (!overflows()) {
        return;
      }
      let fits = 0;
      let over = total;
      while (over - fits > 1) {
        const middle = Math.floor((fits + over) / 2);
        show(middle);
        if (overflows()) {
          over = middle;
        } else {
          fits = middle;
        }
      }
      show(fits);
    };
    const sizes = new ResizeObserver(fit);
    const refit = () => {
      width = -1;
      fit();
    };
    if (!expanded && element !== null) {
      sizes.observe(element);
      document.fonts.addEventListener("loadingdone", refit);
    }
    return () => {
      sizes.disconnect();
      document.fonts.removeEventListener("loadingdone", refit);
    };
  }, [expanded, text]);

  const cut = !expanded && length !== undefined;
  return (
    <p
      ref={box}
      className={cn(
        "type-detail-desc text-text-muted m-0 text-pretty wrap-break-word select-text",
        !expanded && "max-h-detail-desc overflow-hidden"
      )}
    >
      <InlineMarkdown text={text} length={cut ? length : undefined} />
      {cut && (
        <span className="whitespace-nowrap">
          {"… "}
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
      )}
    </p>
  );
};
