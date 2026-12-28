// Hide sensitive values, a switch in Settings, Presentation: whether a value that holds a credential
// shows as dots, for a screen others see. It changes only what is on screen, so it is kept in
// localStorage and works in the browser too.
import { useLocalStorage } from "@mantine/hooks";
import { useState } from "react";

export const useHideSensitive = () =>
  useLocalStorage({
    defaultValue: false,
    getInitialValueInEffect: false,
    key: "agentx.hide-sensitive",
  });

export interface Reveal {
  shown: boolean;
  onToggle: () => void;
}

/**
 * Whether a value shows as dots, and what its `RevealButton` takes. There is nothing to reveal for
 * one that holds no credential, or while the switch is off.
 */
export const useCovered = (
  secret: boolean
): { covered: boolean; reveal?: Reveal } => {
  const [hide] = useHideSensitive();
  const [shown, setShown] = useState(false);
  return hide && secret
    ? {
        covered: !shown,
        reveal: {
          onToggle: () => {
            setShown(!shown);
          },
          shown,
        },
      }
    : { covered: false };
};
