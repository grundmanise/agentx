// The routes of the Evals screen: an eval by its id, and the form of a new one.
import { EVALS_PATH } from "#/app/screens.ts";
import { navigateTo } from "#/lib/navigate.ts";

/** The key of the New eval form in the route, which is no eval's id. */
export const NEW = "new";

const pathOf = (key: string) => `${EVALS_PATH}/${encodeURIComponent(key)}`;

export const openEval = (id: string, options?: { replace: boolean }) => {
  navigateTo(pathOf(id), options);
};

export const openNewEval = (options?: { replace: boolean }) => {
  navigateTo(pathOf(NEW), options);
};
