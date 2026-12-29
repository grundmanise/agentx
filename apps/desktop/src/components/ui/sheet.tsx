// shadcn/ui Sheet (`pnpm dlx shadcn@latest add sheet`), on our tokens: DESIGN.md §6 "Sheet".
// The design has one sheet, at the right edge, so there is no `side`: the content keeps the right
// side's classes, which slide it in and out. Its parts keep shadcn's names and `data-slot`
// attributes and take no `className`; the close is our ghost Button, in the header. Every sheet has
// a handle on its left edge that drags its width, which each sheet keeps. A sheet is `modal`, or
// `beside` the page: the page then has no scrim and stays live under it.
import { cva } from "class-variance-authority";
import { Dialog as SheetPrimitive } from "radix-ui";
import { createContext, use, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";

import { CloseIcon } from "#/components/icons/close.tsx";
import { Button } from "#/components/ui/button.tsx";
import { useReturnFocus } from "#/components/ui/dialog.tsx";
import { cn } from "#/lib/utils.ts";
import type { OwnProps } from "#/lib/utils.ts";
import { keepSheetWidth, sheetWidth } from "#/store/sheet.ts";
import type { SheetName } from "#/store/sheet.ts";

/**
 * How a sheet stands to the page: `modal`, over a scrim that keeps the page out of reach, or
 * `beside` it, with no scrim, so that the page can be read and clicked while the sheet is open.
 */
type SheetKind = "modal" | "beside";

const Kind = createContext<SheetKind>("modal");

const Sheet = ({
  kind = "modal",
  ...props
}: Omit<OwnProps<typeof SheetPrimitive.Root>, "modal"> & {
  kind?: SheetKind;
}) => (
  <Kind value={kind}>
    <SheetPrimitive.Root
      data-slot="sheet"
      modal={kind === "modal"}
      {...props}
    />
  </Kind>
);

const SheetTrigger = ({
  ...props
}: OwnProps<typeof SheetPrimitive.Trigger>) => (
  <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
);

const SheetClose = ({ ...props }: OwnProps<typeof SheetPrimitive.Close>) => (
  <SheetPrimitive.Close data-slot="sheet-close" {...props} />
);

const SheetPortal = ({ ...props }: OwnProps<typeof SheetPrimitive.Portal>) => (
  <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
);

/**
 * What a sheet opens over: the page, under any dialog, or a dialog, such as the What's new sheet
 * of the Update skills dialog. Over a dialog, the sheet and its scrim take the dialog's layer,
 * later in the document, so they sit above it.
 */
type SheetLayer = "page" | "dialog";

const layerVariants = cva("", {
  defaultVariants: { over: "page" },
  variants: {
    over: {
      dialog: "z-50",
      page: "z-40",
    },
  },
});

/** `shell.scrim` behind the sheet, which fades in and out with it. */
const SheetOverlay = ({
  over,
  ...props
}: OwnProps<typeof SheetPrimitive.Overlay> & { over?: SheetLayer }) => (
  <SheetPrimitive.Overlay
    data-slot="sheet-overlay"
    className={cn(
      "bg-shell-scrim data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 data-[state=closed]:pointer-events-none!",
      layerVariants({ over })
    )}
    {...props}
  />
);

const widthVariants = cva("", {
  variants: {
    kind: { beside: "w-sheet-beside-dragged", modal: "w-sheet-dragged" },
  },
});

/** What lies over a sheet beside the page: a click on it is no click on the page. */
const OVER_SHEET =
  "[data-sonner-toaster], [data-radix-popper-content-wrapper], [role=dialog], [role=alertdialog], [data-slot$=overlay]";

const FIELDS = "input, textarea, [contenteditable=true]";

const isIn = (target: EventTarget | null, selector: string) =>
  target instanceof Element && target.closest(selector) !== null;

/**
 * What a sheet beside the page does with the focus, clicks and Escape: it takes the focus itself
 * as it opens, stays open while the focus moves to the page or a click lands on something over it,
 * and leaves Escape in a field to the field. A click on the page closes it unless the caller's
 * `onPointerDownOutside` prevents that.
 */
const besideProps = ({
  onPointerDownOutside,
}: Pick<
  OwnProps<typeof SheetPrimitive.Content>,
  "onPointerDownOutside"
>): Partial<OwnProps<typeof SheetPrimitive.Content>> => ({
  onEscapeKeyDown: (event) => {
    if (isIn(event.target, FIELDS)) {
      event.preventDefault();
    }
  },
  onFocusOutside: (event) => {
    event.preventDefault();
  },
  onOpenAutoFocus: (event) => {
    event.preventDefault();
    if (event.currentTarget instanceof HTMLElement) {
      event.currentTarget.focus();
    }
  },
  onPointerDownOutside: (event) => {
    if (isIn(event.detail.originalEvent.target, OVER_SHEET)) {
      event.preventDefault();
    } else {
      onPointerDownOutside?.(event);
    }
  },
});

/**
 * `sheet.width`, or `sheet.beside-width` beside the page, which the user drags between `sheet.min-width` and `sheet.max-width`, inset
 * `sheet.inset` from the top, right and bottom, `sheet.bg` with `sheet.border`, `sheet.radius`,
 * `overlay.shadow` and `sheet.padding`. It slides in from past the window's right edge, and back
 * out, with shadcn's own classes (DESIGN.md §8), and takes no clicks while it closes.
 */
const SHEET_CONTENT =
  "rounded-sheet border-sheet-border bg-sheet-bg shadow-overlay top-sheet right-sheet bottom-sheet py-sheet-y px-sheet min-w-sheet max-w-sheet data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right-sheet fixed flex flex-col gap-6 overflow-hidden border transition ease-in-out outline-none data-[state=closed]:pointer-events-none! data-[state=closed]:duration-300 data-[state=open]:duration-500";

const SLIDE_IN =
  "data-[state=open]:animate-in data-[state=open]:slide-in-from-right-sheet";

/** The CSS variable that `w-sheet-dragged` reads, set on the sheet. */
const DRAGGED_WIDTH = "--sheet-dragged-width";

/** The width a sheet takes as drawn, which its minimum and maximum width have clamped. */
const drawnWidth = (sheet: HTMLElement) =>
  Math.round(sheet.getBoundingClientRect().width);

/**
 * Sets the width the sheet asks for, or its default when `width` is null. A negative width is
 * invalid CSS, which would drop the minimum width too, so it stops at 0 and the minimum clamps it.
 */
const setWidth = (sheet: HTMLElement, width: number | null) => {
  if (width === null) {
    sheet.style.removeProperty(DRAGGED_WIDTH);
  } else {
    sheet.style.setProperty(DRAGGED_WIDTH, `${Math.max(0, width)}px`);
  }
};

/** A computed length in pixels, such as "420px", rounded. */
const pixels = (length: string) =>
  Math.round(Number(length.replace(/px$/u, "")));

/** The width a sheet takes as drawn, and the least and most it can take, in pixels. */
const widthRange = (sheet: HTMLElement) => {
  const style = getComputedStyle(sheet);
  return {
    max: pixels(style.maxWidth),
    min: pixels(style.minWidth),
    now: drawnWidth(sheet),
  };
};

/**
 * The handle on the left edge of the sheet `name`, `sheet.handle-width` wide: dragging it moves
 * the sheet's left edge, and a double click or Home brings back the default width. It shows
 * `sheet.handle` on hover, and the focus ring colour on focus. The sheet opens at the width the
 * user left it at, which the handle keeps, clamped, when a drag ends. Its value is the sheet's
 * width in pixels, between its least and most.
 */
const ResizeHandle = ({ name }: { name: SheetName }) => {
  const handle = useRef<HTMLDivElement>(null);
  // Where the drag started and how wide the sheet was then; null while no drag runs.
  const drag = useRef<{ x: number; width: number } | null>(null);
  const sheet = () => handle.current?.parentElement ?? undefined;
  const [range, setRange] = useState<ReturnType<typeof widthRange>>();

  /** Sets the width the sheet asks for, as `setWidth`, and the value the handle says. */
  const resize = (el: HTMLElement, width: number | null) => {
    setWidth(el, width);
    setRange(widthRange(el));
  };

  // The sheet opens at the width the user left it at. Only the handle changes it after that.
  useLayoutEffect(() => {
    const el = handle.current?.parentElement;
    if (el) {
      setWidth(el, sheetWidth(name));
      setRange(widthRange(el));
    }
  }, [name]);

  const reset = () => {
    const el = sheet();
    if (el !== undefined) {
      resize(el, null);
    }
    keepSheetWidth(name, null);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const el = sheet();
    if (el === undefined || event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { width: drawnWidth(el), x: event.clientX };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = sheet();
    if (el === undefined || drag.current === null) {
      return;
    }
    // The sheet is at the right edge, so moving the handle left widens it.
    resize(el, drag.current.width + drag.current.x - event.clientX);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const el = sheet();
    if (el === undefined || drag.current === null) {
      return;
    }
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const dragged = drawnWidth(el);
    resize(el, dragged);
    keepSheetWidth(name, dragged);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Home") {
      event.preventDefault();
      reset();
    }
  };

  return (
    // The handle is last in the sheet, so the focus the sheet takes on opening goes to the header.
    <div
      ref={handle}
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a focusable separator is a widget, which `hr` cannot be
      role="separator"
      aria-label="Resize"
      aria-orientation="vertical"
      aria-valuenow={range?.now}
      aria-valuemin={range?.min}
      aria-valuemax={range?.max}
      tabIndex={0}
      className="w-sheet-handle hover:bg-sheet-handle focus-visible:bg-shell-focus-ring active:bg-sheet-handle absolute inset-y-0 left-0 cursor-col-resize touch-none outline-none"
      onDoubleClick={reset}
      onFocus={() => {
        const el = sheet();
        if (el !== undefined) {
          setRange(widthRange(el));
        }
      }}
      onKeyDown={onKeyDown}
      onLostPointerCapture={onPointerEnd}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
    />
  );
};

/** The content itself, which mounts as the sheet opens. */
const SheetPopup = ({
  name,
  over,
  still = false,
  onCloseAutoFocus,
  children,
  ...props
}: OwnProps<typeof SheetPrimitive.Content> & {
  name: SheetName;
  over?: SheetLayer;
  /** Whether it opens in its place, with no slide. */
  still?: boolean;
}) => {
  const returnFocus = useReturnFocus(onCloseAutoFocus);
  const kind = use(Kind);
  return (
    <SheetPrimitive.Content
      data-slot="sheet-content"
      className={cn(
        SHEET_CONTENT,
        !still && SLIDE_IN,
        layerVariants({ over }),
        widthVariants({ kind })
      )}
      onCloseAutoFocus={returnFocus}
      {...props}
      {...(kind === "beside" && besideProps(props))}
    >
      {children}
      <ResizeHandle name={name} />
    </SheetPrimitive.Content>
  );
};

/**
 * A column: the header, then the content, which scrolls down only; the handle on its left edge.
 * `name` is the sheet whose width the drag keeps.
 */
const SheetContent = ({
  over,
  ...props
}: OwnProps<typeof SheetPrimitive.Content> & {
  name: SheetName;
  over?: SheetLayer;
  /** Whether it opens in its place, with no slide. */
  still?: boolean;
}) => (
  <SheetPortal>
    {use(Kind) === "modal" && <SheetOverlay over={over} />}
    <SheetPopup over={over} {...props} />
  </SheetPortal>
);

/** The title and the description, with a ghost Close at the top right, after `actions`. */
const SheetHeader = ({
  actions,
  children,
}: {
  /** Icon buttons before Close, such as the ones that go to the previous and the next item. */
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <div data-slot="sheet-header" className="flex items-start gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
    {actions}
    <SheetClose asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Close"
        track="sheet.close"
      >
        <CloseIcon />
      </Button>
    </SheetClose>
  </div>
);

const SheetFooter = ({ ...props }: OwnProps<"div">) => (
  <div
    data-slot="sheet-footer"
    className="mt-auto flex justify-end gap-2"
    {...props}
  />
);

const SheetTitle = ({ ...props }: OwnProps<typeof SheetPrimitive.Title>) => (
  <SheetPrimitive.Title
    data-slot="sheet-title"
    className="type-dialog-title text-dialog-title m-0"
    {...props}
  />
);

/** Under the title, in mono: the name of what the sheet is about. */
const SheetDescription = ({
  ...props
}: OwnProps<typeof SheetPrimitive.Description>) => (
  <SheetPrimitive.Description
    data-slot="sheet-description"
    className="type-technical text-text-caption m-0 truncate"
    {...props}
  />
);

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
};
