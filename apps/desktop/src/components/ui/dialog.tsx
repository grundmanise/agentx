// shadcn/ui Dialog (`pnpm dlx shadcn@latest add dialog`), on our tokens: DESIGN.md §2.2
// "Overlays", §4 "Overlays" and §5. Its parts keep shadcn's names and `data-slot` attributes and
// take no `className`: the content's placement is a variant, and the close is our ghost Button.
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import { CloseIcon } from "#/components/icons/close.tsx";
import { Button } from "#/components/ui/button.tsx";
import type { OwnProps } from "#/lib/utils.ts";

const Dialog = ({ ...props }: OwnProps<typeof DialogPrimitive.Root>) => (
  <DialogPrimitive.Root data-slot="dialog" {...props} />
);

const DialogTrigger = ({
  ...props
}: OwnProps<typeof DialogPrimitive.Trigger>) => (
  <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
);

const DialogPortal = ({
  ...props
}: OwnProps<typeof DialogPrimitive.Portal>) => (
  <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
);

const DialogClose = ({ ...props }: OwnProps<typeof DialogPrimitive.Close>) => (
  <DialogPrimitive.Close data-slot="dialog-close" {...props} />
);

/**
 * `shell.scrim-strong` behind a dialog and the palette. It fades in and out with shadcn's classes
 * (DESIGN.md §8), and while it fades out, clicks go through it to what is under it.
 */
const dialogOverlayVariants = cva(
  "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 fixed inset-0 z-50 data-[state=closed]:pointer-events-none!",
  {
    defaultVariants: { overlay: "scrim" },
    variants: {
      overlay: {
        // The drop overlay's blur and scrim, there at once: a drop's dialog takes over from it.
        drop: "bg-drop-scrim backdrop-blur-drop",
        scrim:
          "bg-shell-scrim-strong data-[state=open]:animate-in data-[state=open]:fade-in-0",
      },
    },
  }
);

const DialogOverlay = ({
  overlay,
  ...props
}: OwnProps<typeof DialogPrimitive.Overlay> &
  VariantProps<typeof dialogOverlayVariants>) => (
  <DialogPrimitive.Overlay
    data-slot="dialog-overlay"
    className={dialogOverlayVariants({ overlay })}
    {...props}
  />
);

// It fades and zooms in and out with shadcn's classes (DESIGN.md §8); while it closes, clicks go
// through it.
const dialogContentVariants = cva(
  "border-overlay-border bg-overlay-bg shadow-overlay data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed z-50 flex flex-col border duration-200 outline-none data-[state=closed]:pointer-events-none!",
  {
    defaultVariants: { kind: "dialog" },
    variants: {
      kind: {
        // Centred, `dialog.width`, `dialog.padding` and `dialog.gap` between its blocks, at most
        // `dialog.max-height` high: a block with `min-h-0` and its own scroll gives up the room.
        dialog:
          "rounded-dialog w-dialog p-dialog gap-dialog max-h-dialog top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
        // Nearly the whole window: `dialog.window-inset` from each edge.
        fullscreen: "rounded-dialog p-dialog gap-dialog inset-dialog-window",
        // The palette: `palette.top` from the window top, `palette.width`, no padding of its own.
        palette:
          "rounded-palette top-palette w-palette left-1/2 -translate-x-1/2 overflow-hidden",
      },
    },
  }
);

/**
 * What gets the focus back when an overlay that `focused` opened closes: `focused` itself, or, for
 * an item of a menu, which is gone by then, the control that opened the menu.
 */
const openerOf = (focused: Element | null) => {
  const trigger = focused
    ?.closest("[role=menu]")
    ?.getAttribute("aria-labelledby");
  return trigger === null || trigger === undefined
    ? focused
    : document.querySelector(`#${CSS.escape(trigger)}`);
};

/** The openers of each open overlay, best first, in the order the overlays opened. */
const openOverlays: (Element | null)[][] = [];

/**
 * The `onCloseAutoFocus` of an overlay's content, called in a component that mounts with that
 * content: as the overlay closes, it gives the focus back to what opened it (`openerOf`), which
 * Radix does only for a Trigger. A handler that prevents the default moves the focus itself. An
 * overlay that opened as this one closed, such as a dialog the palette runs, keeps the focus and
 * gives it back to this one's opener when it closes, as its own went with this one.
 */
const useReturnFocus = (onCloseAutoFocus?: (event: Event) => void) => {
  const openers = useRef([openerOf(document.activeElement)]);
  useEffect(() => {
    const { current } = openers;
    openOverlays.push(current);
    return () => {
      openOverlays.splice(openOverlays.indexOf(current), 1);
    };
  }, []);
  return (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) {
      return;
    }
    if (
      document.activeElement !== null &&
      document.activeElement !== document.body
    ) {
      openOverlays.at(-1)?.push(...openers.current);
      return;
    }
    const opener = openers.current.find(
      (element): element is HTMLElement =>
        element instanceof HTMLElement &&
        element !== document.body &&
        element.isConnected
    );
    if (opener !== undefined) {
      event.preventDefault();
      opener.focus();
    }
  };
};

/** The content itself, which mounts as the dialog opens. */
const DialogPopup = ({
  kind,
  onCloseAutoFocus,
  ...props
}: OwnProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof dialogContentVariants>) => {
  const returnFocus = useReturnFocus(onCloseAutoFocus);
  return (
    <DialogPrimitive.Content
      data-slot="dialog-content"
      className={dialogContentVariants({ kind })}
      onCloseAutoFocus={returnFocus}
      {...props}
    />
  );
};

const DialogContent = ({
  overlay,
  ...props
}: OwnProps<typeof DialogPrimitive.Content> &
  VariantProps<typeof dialogContentVariants> &
  VariantProps<typeof dialogOverlayVariants>) => (
  <DialogPortal>
    <DialogOverlay overlay={overlay} />
    <DialogPopup {...props} />
  </DialogPortal>
);

/** The title and the description, with a ghost Close at the top right. */
const DialogHeader = ({
  showCloseButton = true,
  children,
}: {
  showCloseButton?: boolean;
  children: ReactNode;
}) => (
  <div data-slot="dialog-header" className="flex items-start gap-3">
    <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
    {showCloseButton && (
      <DialogClose asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close"
          track="dialog.close"
        >
          <CloseIcon />
        </Button>
      </DialogClose>
    )}
  </div>
);

const DialogFooter = ({ ...props }: OwnProps<"div">) => (
  <div
    data-slot="dialog-footer"
    className="flex justify-end gap-2"
    {...props}
  />
);

/**
 * The footer's left side, where a dialog says how its run stands, such as "Updating 2 of 4…", then
 * how it went (DESIGN.md §6 "Dialog"). One look in every dialog that runs a command.
 */
const DialogStatus = ({ ...props }: OwnProps<"output">) => (
  <output
    data-slot="dialog-status"
    className="type-secondary text-text-hint flex min-w-0 flex-1 items-center"
    {...props}
  />
);

const DialogTitle = ({ ...props }: OwnProps<typeof DialogPrimitive.Title>) => (
  <DialogPrimitive.Title
    data-slot="dialog-title"
    className="type-dialog-title text-dialog-title m-0"
    {...props}
  />
);

const DialogDescription = ({
  ...props
}: OwnProps<typeof DialogPrimitive.Description>) => (
  <DialogPrimitive.Description
    data-slot="dialog-description"
    className="type-secondary text-dialog-subtitle m-0"
    {...props}
  />
);

export {
  dialogOverlayVariants,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogStatus,
  DialogTitle,
  DialogTrigger,
  dialogContentVariants,
  useReturnFocus,
};
