/**
 * `value` right-aligned in a slot as wide as `widest`, so a count that changes, such as a
 * download's percent, never moves the text before it or resizes what holds it.
 */
export const CountSlot = ({
  value,
  widest,
}: {
  value: string;
  widest: string;
}) => (
  <span className="inline-grid text-end">
    <span aria-hidden className="invisible col-start-1 row-start-1">
      {widest}
    </span>
    <span className="col-start-1 row-start-1">{value}</span>
  </span>
);
