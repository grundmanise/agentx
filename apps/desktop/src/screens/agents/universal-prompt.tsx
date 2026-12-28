import { CopyButton } from "#/components/copy-button.tsx";
import {
  Alert,
  AlertAction,
  AlertContent,
  AlertDescription,
  AlertTitle,
} from "#/components/ui/alert.tsx";

const PROMPT =
  "I keep my instructions for all agents in ~/.agents/AGENTS.md. Set up your configuration so that you read this file in every session. If you have a standard way to read another instructions file, use it. If not, make your global instructions file (AGENTS.md or whatever you use) a symlink to this file. If that file already has instructions, show them to me and ask before you replace it.";

/** For an agent that agentx has no switch for: what the user can ask it to do. */
export const UniversalPrompt = () => (
  <Alert tone="neutral" aria-label="Prompt for any other agent">
    <AlertContent>
      <AlertTitle>For any other agent, paste this prompt in it</AlertTitle>
      <AlertDescription>{PROMPT}</AlertDescription>
    </AlertContent>
    <AlertAction>
      <CopyButton
        label="Copy prompt"
        size="sm"
        track="agents.universal-prompt-copy"
        text={() => PROMPT}
      />
    </AlertAction>
  </Alert>
);
