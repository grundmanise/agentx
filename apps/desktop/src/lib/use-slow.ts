import { useDebouncedValue } from "@mantine/hooks";

/**
 * Whether what is `pending` has been for longer than `spinner.delay`, so that a command that ends
 * at once shows no spinner.
 */
export const useSlow = (pending: boolean) => {
  // spinner.delay
  const [held] = useDebouncedValue(pending, 200);
  return pending && held;
};
