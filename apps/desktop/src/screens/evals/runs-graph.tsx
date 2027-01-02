// The graph of the Runs popover: how the confidence grows with the runs, as a line, over what each
// number of runs costs, as bars. It stands over the slider's track and shares its scale.

/** Its size in pixels, the popover's content across; the slider's thumb is 16 wide and stays inside the track. */
const WIDTH = 330;
const HEIGHT = 96;
const INSET = 8;
/** The share of the height the line takes, under its dot's radius and over the bars' foot. */
const TOP = 8;
const FOOT = 10;
const BAR_WIDTH = 14;
const BAR_SHARE = 0.62;
/** A coin toss, where the line starts from. */
const FLOOR = 0.5;

const xOf = (index: number, count: number) =>
  INSET + (index / Math.max(1, count - 1)) * (WIDTH - 2 * INSET);

interface Point {
  x: number;
  y: number;
}

/** How far the end of a step leans the way its neighbours lie: a sixth of the distance between them. */
const lean = (a: Point, b: Point) => ({
  x: (b.x - a.x) / 6,
  y: (b.y - a.y) / 6,
});

/** A smooth curve through `points`, as one path for each step between two of them. */
const stepsOf = (points: Point[]) =>
  points.slice(1).map((to, i) => {
    const from = points[i] ?? to;
    const before = points[i - 1] ?? from;
    const after = points[i + 2] ?? to;
    const out = lean(before, to);
    const into = lean(from, after);
    return `M${from.x},${from.y}C${from.x + out.x},${from.y + out.y} ${to.x - into.x},${to.y - into.y} ${to.x},${to.y}`;
  });

export const RunsGraph = ({
  runs,
  confidence,
  costs,
}: {
  /** The number of runs picked, from 1 up. */
  runs: number;
  /** The confidence by the number of runs. */
  confidence: number[];
  /** What each number of runs costs, in any unit. */
  costs: number[];
}) => {
  const ceiling = Math.max(...confidence);
  const points = confidence.map((c, i) => ({
    x: xOf(i, confidence.length),
    y: TOP + ((ceiling - c) / (ceiling - FLOOR)) * (HEIGHT - TOP - FOOT),
  }));
  const steps = stepsOf(points);
  const most = Math.max(...costs);
  const at = points[runs - 1];
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden
      focusable="false"
      className="h-eval-graph block w-full"
    >
      {costs.map((cost, i) => {
        const height = (cost / most) * HEIGHT * BAR_SHARE;
        return (
          <rect
            key={i}
            x={xOf(i, costs.length) - BAR_WIDTH / 2}
            y={HEIGHT - height}
            width={BAR_WIDTH}
            height={height}
            rx={3}
            className={
              i < runs ? "fill-eval-graph-bar-on" : "fill-eval-graph-bar"
            }
          />
        );
      })}
      <path
        d={steps.slice(runs - 1).join("")}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        className="stroke-eval-graph-rest"
      />
      <path
        d={steps.slice(0, runs - 1).join("")}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        className="stroke-eval-graph-line"
      />
      {at !== undefined && (
        <circle
          cx={at.x}
          cy={at.y}
          r={5}
          strokeWidth={3}
          className="fill-eval-graph-line stroke-eval-graph-dot-ring"
        />
      )}
    </svg>
  );
};
