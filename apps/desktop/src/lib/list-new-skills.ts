// List new skills to publish, a switch in Settings, Skills: whether the title bar's publish status
// counts and lists the skills never published. It changes only what the app offers, so it is kept
// in localStorage and works in the browser too.
import { useLocalStorage } from "@mantine/hooks";

export const useListNewSkills = () =>
  useLocalStorage({
    defaultValue: true,
    getInitialValueInEffect: false,
    key: "agentx.list-new-skills",
  });
