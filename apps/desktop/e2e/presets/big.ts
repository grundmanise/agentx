// A big machine for the lists at scale: 2,000 skills from 50 sources, installed into Claude Code,
// and 40 agents, all but Claude Code disabled. The last source holds one skill more, which
// nothing installed.
import { agentIds } from "./agents.ts";
import { addAgents, agentx, sourceRepo } from "./kit.ts";
import type { Machine, Skill } from "./kit.ts";

export const sources = 50;
export const perSource = 40;

const topics = [
  "api",
  "css",
  "csv",
  "docker",
  "git",
  "go",
  "graphql",
  "html",
  "json",
  "kotlin",
];
const tasks = [
  "convert",
  "debug",
  "document",
  "explain",
  "format",
  "lint",
  "migrate",
  "review",
];

/** The n-th skill of the machine, such as css-debug-0011. */
export const skill = (n: number): Skill => {
  const topic = topics[n % topics.length] ?? "";
  const task = tasks[Math.floor(n / topics.length) % tasks.length] ?? "";
  return {
    description: `${task[0]?.toUpperCase()}${task.slice(1)} ${topic}, case ${n}`,
    name: `${topic}-${task}-${String(n).padStart(4, "0")}`,
  };
};

/** The last skill of the last source, which nothing installed. */
export const extra = skill(sources * perSource);

export const big = (m: Machine): void => {
  addAgents(m, agentIds);
  agentx(
    m,
    "config",
    "disable",
    ...agentIds.filter((id) => id !== "claude-code")
  );
  for (let i = 0; i < sources; i += 1) {
    const skills = Array.from({ length: perSource }, (_, j) =>
      skill(i * perSource + j)
    );
    const last = i === sources - 1;
    const { url } = sourceRepo(
      m,
      `team-${String(i + 1).padStart(2, "0")}/skills`,
      last ? [...skills, extra] : skills
    );
    agentx(
      m,
      "skill",
      "add",
      url,
      ...(last ? skills.flatMap(({ name }) => ["--name", name]) : ["--all"])
    );
  }
};
