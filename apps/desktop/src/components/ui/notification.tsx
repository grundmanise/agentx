// A Notification (DESIGN.md §6 "Notification"): a shadcn Alert in the `card` tone that floats in
// the window's bottom-left corner, over the screens. It is not modal: it takes no focus and the
// rest of the app stays live. The caller puts AlertContent and AlertAction in it, and takes it away.
import type { ReactNode } from "react";

import { Alert, AlertTile } from "#/components/ui/alert.tsx";
import type { AlertIconName } from "#/components/ui/alert.tsx";

const Notification = ({
  icon,
  label,
  describedBy,
  children,
}: {
  icon: AlertIconName;
  label: string;
  describedBy: string;
  children: ReactNode;
}) => (
  <div
    data-slot="notification"
    className="animate-floating-bar w-notification bottom-notification left-notification shadow-popover rounded-banner fixed z-40"
  >
    <Alert tone="card" aria-label={label} aria-describedby={describedBy}>
      <AlertTile tone="card" icon={icon} />
      {children}
    </Alert>
  </div>
);

export { Notification };
