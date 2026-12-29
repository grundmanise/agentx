// shadcn/ui's Sonner toaster (https://ui.shadcn.com/docs/components/sonner), adapted to the
// app: dark only, our icons, and the colours from tokens. Its colours are Sonner's own CSS
// variables, which `src/styles/index.css` sets from the tokens, as shadcn sets them with `style`.
// A toast's action is the app's own `Button`, which `src/components/toast.tsx` gives Sonner; the
// close button stays Sonner's, named Dismiss.
import { Toaster as Sonner } from "sonner";

import { AlertTriangleIcon } from "#/components/icons/alert-triangle.tsx";
import { CircleCheckIcon } from "#/components/icons/circle-check.tsx";
import { CircleXIcon } from "#/components/icons/circle-x.tsx";
import { Spinner } from "#/components/ui/spinner.tsx";

/**
 * Where toasts show (DESIGN.md §6 "Toast"): top right, `toast.offset` below the title bar and
 * from the window's right edge, so a toast never covers the title bar's publish status. One at a
 * time, tinted by outcome with Sonner's rich colours. Both lengths are the tokens' own CSS
 * variables, so the toast follows the title bar's height.
 */
export const Toaster = () => (
  <Sonner
    theme="dark"
    position="top-right"
    offset={{
      right: "var(--inset-toast)",
      top: "calc(var(--height-titlebar) + var(--inset-toast))",
    }}
    visibleToasts={1}
    richColors
    icons={{
      error: <CircleXIcon />,
      loading: <Spinner />,
      success: <CircleCheckIcon />,
      warning: <AlertTriangleIcon />,
    }}
    containerAriaLabel="Messages"
    toastOptions={{ closeButtonAriaLabel: "Dismiss" }}
  />
);

/** The id of the toaster that holds notifications, for `toasterId`. */
export const NOTIFICATIONS = "notifications";

/**
 * Where notifications show (DESIGN.md §6 "Notification"): a second toaster, bottom left,
 * `notification.offset` from the window's edges, above Settings in the sidebar;
 * `src/styles/index.css` makes it `notification.width` wide. A notification waits for an answer, so it is never in the toasts'
 * one-at-a-time queue. It has no hotkey, so Alt+T still goes to the toasts. Screen readers hear
 * its region as Notifications and the toasts' as Messages.
 */
export const NotificationToaster = () => (
  <Sonner
    id={NOTIFICATIONS}
    theme="dark"
    position="bottom-left"
    offset={{
      bottom: "var(--inset-notification-bottom)",
      left: "var(--inset-notification)",
    }}
    hotkey={[]}
    customAriaLabel="Notifications"
  />
);
