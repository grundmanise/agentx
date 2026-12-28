// Hide passwords and keys, a switch in Settings, General: whether a value of an agent's options that
// holds a credential shows as dots. It changes only what is on screen, so it is kept in localStorage
// and works in the browser too.
import { useLocalStorage } from "@mantine/hooks";

export const useHideSecrets = () =>
  useLocalStorage({
    defaultValue: false,
    getInitialValueInEffect: false,
    key: "agentx.hide-secrets",
  });
