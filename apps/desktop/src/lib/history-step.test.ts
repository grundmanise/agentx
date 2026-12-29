import assert from "node:assert/strict";
import { test } from "node:test";

import { historyStepOf } from "#/lib/history-step.ts";

const press = (key: string, held: Partial<KeyboardEvent> = {}) => ({
  altKey: false,
  ctrlKey: false,
  key,
  metaKey: false,
  shiftKey: false,
  ...held,
});

const meta = { metaKey: true };
const alt = { altKey: true };

const cases = [
  { mac: true, name: "⌘[", press: press("[", meta), step: -1 },
  { mac: true, name: "⌘]", press: press("]", meta), step: 1 },
  { mac: true, name: "⌘←", press: press("ArrowLeft", meta), step: -1 },
  { mac: true, name: "⌘→", press: press("ArrowRight", meta), step: 1 },
  {
    inField: true,
    mac: true,
    name: "⌘[ in a field",
    press: press("[", meta),
    step: -1,
  },
  {
    inField: true,
    mac: true,
    name: "⌘← in a field",
    press: press("ArrowLeft", meta),
    step: undefined,
  },
  {
    mac: true,
    name: "⌥← on macOS",
    press: press("ArrowLeft", alt),
    step: undefined,
  },
  {
    mac: true,
    name: "⇧⌘[",
    press: press("[", { ...meta, shiftKey: true }),
    step: undefined,
  },
  { mac: false, name: "Alt+←", press: press("ArrowLeft", alt), step: -1 },
  { mac: false, name: "Alt+→", press: press("ArrowRight", alt), step: 1 },
  {
    mac: false,
    name: "← alone",
    press: press("ArrowLeft"),
    step: undefined,
  },
  { mac: false, name: "the Back key", press: press("BrowserBack"), step: -1 },
  {
    mac: false,
    name: "the Forward key",
    press: press("BrowserForward"),
    step: 1,
  },
];

test("a key press steps back or forward as a browser's does", () => {
  for (const { inField = false, mac, name, press: pressed, step } of cases) {
    assert.equal(historyStepOf(pressed, inField, mac), step, name);
  }
});
