import { useEffect } from "react";

import type { EvalEvent } from "#/cli/events.gen.ts";
import { useRouteKey } from "#/lib/route-key.ts";
import { EvalList } from "#/screens/evals/eval-list.tsx";
import { NewEval } from "#/screens/evals/new-eval.tsx";
import { NEW } from "#/screens/evals/open.ts";
import { Result } from "#/screens/evals/result.tsx";
import { Running } from "#/screens/evals/running.tsx";
import { loadScreen, useEvals } from "#/screens/evals/store.ts";
import type { RunningEval } from "#/screens/evals/store.ts";

const Pane = ({
  selected,
  running,
}: {
  selected: EvalEvent | undefined;
  running: RunningEval | undefined;
}) => {
  if (selected === undefined) {
    return <NewEval />;
  }
  return selected === running?.eval ? (
    <Running running={running} />
  ) : (
    <Result key={selected.id} listed={selected} />
  );
};

/**
 * The Evals screen: the evals on the left, and on the right the one its route names, the form of
 * a new one, or, with neither, the newest eval.
 */
export const EvalsScreen = () => {
  const evals = useEvals((s) => s.evals);
  const running = useEvals((s) => s.running);
  const key = useRouteKey();
  useEffect(() => {
    void loadScreen();
  }, []);
  const all = [
    ...(running === undefined ? [] : [running.eval]),
    ...(evals ?? []).filter((e) => e.id !== running?.eval.id),
  ];
  const selected =
    key === NEW ? undefined : (all.find((e) => e.id === key) ?? all[0]);
  return (
    <div className="flex min-h-0 flex-1">
      <EvalList
        evals={all}
        runningId={running?.eval.id}
        selectedId={selected?.id}
      />
      <section
        aria-label="Eval"
        className="bg-shell-content-bg px-detail pt-detail-top pb-detail-bottom flex min-w-0 flex-1 flex-col overflow-auto"
      >
        {(evals !== undefined || key === NEW || running !== undefined) && (
          <Pane selected={selected} running={running} />
        )}
      </section>
    </div>
  );
};
