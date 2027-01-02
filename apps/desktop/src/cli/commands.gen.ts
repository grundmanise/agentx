// The commands the agentx CLI takes, generated from its command tree: do
// not edit. To write it again, run in apps/cli:
//   go test ./internal/cli -run TestCommandTypes -update

// The flags of a command, each by name, true when it takes a value.
export type CliFlags = Readonly<Record<string, boolean>>;

// The flags every command takes.
export const GLOBAL_FLAGS: CliFlags = {
  color: true,
  json: false,
  verbose: false,
};

// Every command that runs something, by its words, such as "skill add",
// with its own flags.
export const CLI_COMMANDS: Readonly<Record<string, CliFlags>> = {
  "agent set": {
    in: true,
  },
  "agent show": {
    fetch: false,
  },
  "agent universal": {
    replace: false,
  },
  "agent unset": {
    in: true,
  },
  "agent write": {
    base: true,
  },
  "config get": {},
  "config list": {},
  "config placement": {
    convert: false,
  },
  "config remove": {
    yes: false,
  },
  "config set": {},
  "config skills-folder": {
    library: false,
  },
  doctor: {},
  "eval agents": {},
  "eval list": {},
  "eval remove": {},
  "eval run": {
    agent: true,
    check: true,
    effort: true,
    folder: true,
    model: true,
    prompt: true,
    runs: true,
    source: true,
  },
  "eval show": {},
  machine: {},
  "machine rename": {},
  "machine reset-id": {},
  scan: {
    configuration: true,
    handshake: false,
    project: true,
  },
  serve: {},
  "set add": {},
  "set create": {
    color: true,
    disabled: false,
  },
  "set delete": {},
  "set disable": {},
  "set edit": {
    color: true,
    name: true,
  },
  "set enable": {},
  "set list": {},
  "set remove": {},
  "skill add": {
    all: false,
    copy: false,
    except: true,
    fetch: false,
    name: true,
    to: true,
  },
  "skill check-updates": {},
  "skill diff": {
    commit: true,
    update: false,
  },
  "skill files": {
    configuration: true,
  },
  "skill fork": {
    name: true,
  },
  "skill history": {},
  "skill import": {
    all: false,
    "dry-run": false,
    force: false,
    from: true,
  },
  "skill list": {},
  "skill move": {
    to: true,
  },
  "skill new": {
    description: true,
  },
  "skill place": {
    copy: false,
    force: false,
    to: true,
  },
  "skill publish": {
    message: true,
    to: true,
  },
  "skill relink": {},
  "skill remove": {
    from: true,
    remote: false,
  },
  "skill rename": {},
  "skill show": {
    configuration: true,
  },
  "skill update": {
    abort: false,
    all: false,
    continue: false,
    "keep-local": true,
    "keep-remote": true,
    theirs: false,
  },
  "snapshot apply": {
    yes: false,
  },
  "snapshot save": {
    force: false,
  },
  "source add": {},
  "source default": {
    clear: false,
  },
  "source fetch": {
    all: false,
  },
  "source list": {},
  "source read": {},
  "source remove": {},
  "source skills": {},
  update: {
    check: false,
    nightly: false,
    stable: false,
    version: true,
  },
  version: {},
};
