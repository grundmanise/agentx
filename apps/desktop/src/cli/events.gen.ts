// The types of the events the agentx CLI writes with --json, which
// docs/spec/cli-contract.md describes. Generated from the structs the CLI
// marshals: do not edit. To write it again, run in apps/cli:
//   go test ./internal/cli -run TestEventTypes -update

// The output schema version this app reads. An event of another version is
// refused.
export const SCHEMA_VERSION = 10;

// What every event starts with.
export interface Envelope {
  type: string;
  schema_version: number;
}

// The values a field takes. An open list will gain more values, which the
// app shows as written.
export type SkillKind = "managed" | "unmanaged";
export type SkillState = "current" | "modified";
export type DriftState =
  | "displaced"
  | "missing"
  | "source removed"
  | "upstream removed"
  | (string & Record<never, never>);
export type SetColor =
  | "red"
  | "orange"
  | "amber"
  | "lime"
  | "green"
  | "teal"
  | "sky"
  | "blue"
  | "violet"
  | "pink";
export type EvalState = "running" | "grading" | "done" | "failed";
export type EvalSideName = "with" | "without";
export type PlacementMode = "symlink" | "copy" | "universal";
export type PlacementKind = "symlink" | "copy" | "directory" | "universal";
export type ConfigurationPlacement = "symlink" | "copy" | "universal";
export type AgentConfigFormat = "json" | "toml";
export type AgentOptionType =
  | "boolean"
  | "enum"
  | "integer"
  | "number"
  | "string"
  | "list"
  | "object"
  | "any";
export type UniversalReading = "always" | "import" | "option" | "link";
export type ChangeAuthor = "you" | "outside";
export type SkillOccurrenceKind = "symlink" | "copy" | "directory";
export type SkillOriginKind = "source" | "own" | "plugin" | "agent" | "machine";
export type Transport = "stdio" | "sse" | "streamable-http";
export type ToolKind = "tool" | "prompt" | "resource" | "resource_template";
export type HandshakeReason =
  | "unauthorized"
  | "unreachable"
  | "not_found"
  | "timeout"
  | "failed";
export type OriginKind = "plugin" | "source" | "skill";
export type FileStatus = "added" | "modified" | "deleted";
export type DoctorStatus = "ok" | "warn" | "fail" | "info";
export type UpdateState = "current" | "available" | "updated";
export type UpdateChannel = "stable" | "nightly";
export type LogLevel =
  | "error"
  | "warn"
  | "debug"
  | (string & Record<never, never>);
export type ErrorCode =
  | "usage"
  | "git"
  | "source"
  | "pending_merge"
  | "not_found"
  | "refused"
  | "locked"
  | "store"
  | "interrupted"
  | "internal";
export type PublishOutcome =
  | "pushed"
  | "up to date"
  | "moved"
  | "declined"
  | "denied"
  | "refused";
export type AdoptionState = "candidate" | "adopted" | "managed" | "refused";
export type FolderImportAction = "keep" | "move" | "install" | "place";
export type AdoptionProblem = "removed" | "source";
export type AdoptionTool = "vercel" | "skillshare";
export type AdoptionRefusal =
  | "name_taken"
  | "symlink"
  | "file"
  | "no_skill_file"
  | "tracked"
  | "unplaced"
  | "invalid_name"
  | "repository"
  | (string & Record<never, never>);
export type ImportState = "present" | "missing" | "different";
export type ImportAction =
  | "installed"
  | "updated"
  | "placed"
  | "unplaced"
  | "kept"
  | "skipped";
export type MachineDerivation = "platform" | "random";
export type SourceAccess = "writable" | "read-only" | "unknown";
export type ProgressPhase =
  | "fetch"
  | "publish"
  | "blobs"
  | "import"
  | "install"
  | "rescan"
  | "update";

// The exit code of each error code, the ok of success included.
export const EXIT_CODES = {
  git: 2,
  internal: 10,
  interrupted: 9,
  locked: 7,
  not_found: 5,
  ok: 0,
  pending_merge: 4,
  refused: 6,
  source: 3,
  store: 8,
  usage: 1,
} as const;
export type ExitCode = (typeof EXIT_CODES)[keyof typeof EXIT_CODES];

// The objects events and method results carry.
export interface Settings {
  schema_version: number;
  label?: string;
  telemetry?: string;
  accept_operations: boolean;
  ignore_system_files: boolean;
  copy_configurations: string[];
  skills_folder?: string;
  sources: SettingsSource[];
  copy_mode: Record<string, string[]>;
}

export interface AgentConfig {
  path: string;
  format: AgentConfigFormat;
  exists: boolean;
  error?: string;
  options: AgentOptionValue[];
}

export interface InstructionFile {
  path: string;
  exists: boolean;
  link_to?: string;
  unused?: boolean;
  text: string;
  hash: string;
  error?: string;
}

export interface UniversalInstructions {
  path: string;
  reads: boolean;
  how: UniversalReading;
  file?: string;
  changeable: boolean;
  replaces?: boolean;
  reason?: string;
}

export interface UniversalReader {
  id: string;
  name: string;
  universal: UniversalInstructions;
}

export interface AgentHistory {
  changes: AgentFileChange[];
  texts: Record<string, string>;
}

export interface Machine {
  id: string;
  label: string;
  derivation: MachineDerivation;
  home: string;
  settings_file: string;
  library: string;
  universal: string;
}

export interface Source {
  id: string;
  url: string;
  address?: string;
  alias?: string;
  default?: boolean;
  pin?: string;
  access?: SourceAccess;
  access_checked?: string;
  default_branch?: string;
  last_fetched?: string;
  added?: string;
  commit?: string;
  skills?: number;
}

export interface LibraryEntry {
  name: string;
  kind: SkillKind;
  source?: string;
  subpath?: string;
  upstream?: string;
  upstream_subpath?: string;
  source_hash?: string;
  content_hash: string;
  state?: SkillState;
  drift?: DriftState[];
  candidate?: LibraryCandidate;
  pending_merge?: boolean;
  skill_folder?: string;
  folder_missing?: boolean;
  placements: LibraryPlacement[];
}

export interface ChangedFile {
  path: string;
  status: FileStatus;
}

export interface ForkOrigin {
  kind: OriginKind;
  skill: string;
  plugin?: string;
  marketplace?: string;
  source?: string;
  path?: string;
  url?: string;
  skill_url?: string;
}

export interface ConflictFile {
  path: string;
  base: string | null;
  mine: string | null;
  theirs: string | null;
  mine_text?: string;
  theirs_text?: string;
}

export interface SnapshotSkill {
  name: string;
  kind: SkillKind;
  commit?: string;
  source?: string;
  subpath?: string;
  source_hash?: string;
  source_commit?: string;
  placements: string[];
}

export interface SetSkill {
  id: string;
  name: string;
}

export interface EvalModel {
  id: string;
  label: string;
  efforts: string[];
}

export interface EvalCheck {
  text: string;
  given: boolean;
}

export interface EvalSide {
  score: number | null;
  skill_used: number;
  runs: EvalRun[];
}

export interface EvalUsage {
  duration_ms: number;
  tokens: number;
  cost_usd: number | null;
}

export interface Inventory {
  instance_id: string;
  scan_counter: number;
  machine: Machine;
  settings: InventorySettings;
  sources: Source[];
  updates_checked?: string;
  configurations: Configuration[];
  skills: SkillNode[];
  library: LibraryEntry[];
  installs: Install[];
  arrivals: Arrival[];
  sets: SkillSet[];
  adoptable: Adoptable[];
  mcp_servers: McpServer[];
  plugins: Plugin[];
  edges: Edge[];
  warnings: string[];
}

export interface SearchResult {
  source: string;
  subpath: string;
  name: string;
  description: string;
  tree: string;
}

export interface ListedSkill {
  subpath: string;
  name: string;
  description: string;
  tree: string;
}

export interface SettingsSource {
  url: string;
  address?: string;
  alias?: string;
  default?: boolean;
  pin?: string;
  access?: SourceAccess;
  access_checked?: string;
  default_branch?: string;
  last_fetched?: string;
  added?: string;
}

export interface AgentOptionValue extends AgentOption {
  listed: boolean;
  group?: boolean;
  set: boolean;
  value?: unknown;
  secret?: boolean;
  warning?: string;
}

export interface AgentFileChange {
  id: number;
  at: string;
  by?: ChangeAuthor;
  file: string;
  option?: string[];
  old?: unknown;
  new?: unknown;
  secret?: boolean;
  old_text?: string;
  new_text?: string;
}

export interface LibraryCandidate {
  content_hash: string;
}

export interface LibraryPlacement {
  configuration: string;
  path: string;
  mode: PlacementMode;
  kind: PlacementKind;
}

export interface EvalRun {
  state: EvalState;
  usage: EvalUsage;
  skill_used: boolean;
  score: number | null;
  results: EvalResult[];
  error?: string;
  answer?: string;
  diff?: string;
}

export interface InventorySettings {
  ignore_system_files: boolean;
  skills_folder?: string;
  telemetry?: string;
  anonymous_id?: string;
}

export interface Configuration {
  id: string;
  client: string;
  name: string;
  path: string;
  placement: ConfigurationPlacement;
  reads_universal: boolean;
  skill_dirs: string[];
  plugin_dirs: string[];
  enabled_plugins: Record<string, boolean>;
  files: AgentFiles | null;
}

export interface SkillNode {
  physical_id: string;
  logical_id: string;
  name: string;
  origin: SkillOrigin;
  versions: SkillVersion[];
  occurrences: SkillOccurrence[];
}

export interface Install {
  source?: string;
  dir?: string;
  name: string;
  added?: string;
  removed?: string;
  hash?: string;
  source_commit?: string;
}

export interface Arrival {
  source: string;
  dir: string;
  subpath: string;
  name: string;
  time: string;
}

export interface SkillSet {
  name: string;
  color: SetColor;
  skills: string[];
  disabled?: boolean;
}

export interface Adoptable {
  tool: AdoptionTool;
  source?: string;
  skills: string[];
  managed?: string[];
  refused?: RefusedAdoption[];
  as?: Record<string, string>;
}

export interface McpServer {
  physical_id: string;
  logical_id: string;
  name: string;
  versions: ServerVersion[];
  occurrences: ServerOccurrence[];
}

export interface Plugin {
  physical_id: string;
  logical_id: string;
  name: string;
  marketplace: string;
  built_in?: boolean;
  occurrences: PluginOccurrence[];
}

export interface Edge {
  from: string;
  to: string;
}

export interface AgentOption {
  path: string[];
  type: AgentOptionType;
  accepts?: string[];
  choices?: string[];
  default?: string | number | boolean;
  description?: string;
}

export interface EvalResult {
  passed: boolean;
  evidence: string;
}

export interface AgentFiles extends AgentFacts {
  last_change: AgentChange | null;
}

export interface SkillOrigin {
  kind: SkillOriginKind;
  source?: string;
  plugin?: string;
  configuration?: string;
}

export interface SkillVersion {
  content_hash: string;
  description: string;
  name?: string;
}

export interface SkillOccurrence {
  id: string;
  path: string;
  resolved_path: string;
  kind: SkillOccurrenceKind;
  content_hash: string;
}

export interface RefusedAdoption {
  name: string;
  reason: AdoptionRefusal;
  path?: string;
  link?: string;
}

export interface ServerVersion {
  signature: string;
  signature_at: string;
  tools?: McpTool[];
}

export interface ServerOccurrence {
  id: string;
  name: string;
  configuration: string;
  config_file: string;
  command: string;
  args: string[];
  env_keys: string[];
  url: string;
  header_keys: string[];
  transport: Transport;
  signature: string;
  handshake: boolean;
  handshake_error?: HandshakeError;
  plugin?: string;
  enabled?: boolean;
  secret?: boolean;
}

export interface PluginOccurrence {
  id: string;
  path: string;
  version: string;
  hooks: Hook[];
  icon?: string;
  url?: string;
}

export interface AgentFacts {
  config: AgentConfigFacts | null;
  instructions: string[];
  universal: boolean | null;
  account_instructions?: string;
}

export interface AgentChange {
  at: string;
  by?: ChangeAuthor;
}

export interface McpTool {
  id: string;
  kind: ToolKind;
  name: string;
  uri?: string;
  description: string;
  input_schema?: Record<string, unknown>;
  output_schema?: Record<string, unknown>;
  hash?: string;
  schema_hash?: string;
}

export interface HandshakeError {
  reason: HandshakeReason;
  message: string;
  hint: string;
}

export interface Hook {
  event: string;
  name: string;
}

export interface AgentConfigFacts {
  path: string;
  exists: boolean;
  set: number;
  schema?: string;
  error?: string;
}

// One type per event type.
export interface VersionEvent {
  type: "version";
  schema_version: number;
  cli_version: string;
}

export interface UpdateEvent {
  type: "update";
  schema_version: number;
  state: UpdateState;
  channel: UpdateChannel;
  current_version: string;
  version: string;
  path: string;
}

export interface SettingsEvent {
  type: "settings";
  schema_version: number;
  settings: Settings;
  anonymous_id?: string;
}

export interface ConfigRemovalEvent {
  type: "config_removal";
  schema_version: number;
  id: string;
  name: string;
  path: string;
}

export interface AgentEvent {
  type: "agent";
  schema_version: number;
  id: string;
  name: string;
  path: string;
  known: boolean;
  config: AgentConfig | null;
  options_in_app?: boolean;
  instructions: InstructionFile[];
  universal: UniversalInstructions | null;
  account_instructions?: string;
  readers: UniversalReader[];
  history: AgentHistory;
}

export interface MachineEvent extends Machine {
  type: "machine";
  schema_version: number;
  store?: string;
  store_bytes?: number;
  sources?: string;
  sources_bytes?: number;
}

export interface SourceEvent extends Source {
  type: "source";
  schema_version: number;
  access_reason?: string;
  subpath?: string;
  previous_commit?: string;
}

export interface SourceSkillEvent {
  type: "source_skill";
  schema_version: number;
  source: string;
  subpath: string;
  name: string;
  description: string;
  tree: string;
}

export interface ProgressEvent {
  type: "progress";
  schema_version: number;
  phase: ProgressPhase;
  subject?: string;
  current: number;
  total?: number;
}

export interface LibrarySkillEvent extends LibraryEntry {
  type: "library_skill";
  schema_version: number;
}

export interface DiffEvent {
  type: "diff";
  schema_version: number;
  name: string;
  path: string;
  status: FileStatus;
  patch: string;
  update?: boolean;
}

export interface SkillFileEvent {
  type: "skill_file";
  schema_version: number;
  name: string;
  path: string;
  size: number;
  binary: boolean;
  lines?: number;
  content?: string;
  truncated?: boolean;
  ignored?: boolean;
}

export interface HistoryEvent {
  type: "history";
  schema_version: number;
  name: string;
  commit: string;
  parents: string[];
  time?: string;
  author: string;
  subject: string;
  message: string;
  machine?: string;
  files: ChangedFile[];
  origin?: ForkOrigin;
  import?: boolean;
  installed?: boolean;
}

export interface SkillVersionEvent {
  type: "skill_version";
  schema_version: number;
  name: string;
  commit: string;
  content_hash?: string;
  time?: string;
  first?: boolean;
}

export interface UpdateAvailableEvent {
  type: "update_available";
  schema_version: number;
  name: string;
  kind: SkillKind;
  source?: string;
  subpath?: string;
  upstream?: string;
  upstream_subpath?: string;
  source_hash: string;
  candidate: string;
  candidate_hash: string;
  files: ChangedFile[];
}

export interface ConflictEvent {
  type: "conflict";
  schema_version: number;
  name: string;
  kind: SkillKind;
  base: string;
  mine: string;
  theirs: string;
  files: ConflictFile[];
  merged?: ConflictFile[];
}

export interface ExportEvent {
  type: "export";
  schema_version: number;
  path: string;
  skills: number;
}

export interface ImportSkillEvent extends SnapshotSkill {
  type: "import_skill";
  schema_version: number;
  state: ImportState;
  local_commit?: string;
  action: ImportAction;
  reason?: string;
}

export interface PublishEvent {
  type: "publish";
  schema_version: number;
  name: string;
  outcome: PublishOutcome;
  commit?: string;
  source: string;
  branch?: string;
}

export interface SetEvent {
  type: "set";
  schema_version: number;
  name: string;
  color: SetColor;
  skills: SetSkill[];
  disabled?: boolean;
}

export interface EvalAgentEvent {
  type: "eval_agent";
  schema_version: number;
  agent: string;
  reason?: string;
  models: EvalModel[];
}

export interface EvalConfidenceEvent {
  type: "eval_confidence";
  schema_version: number;
  with: number;
  without: number;
  confidence: number[];
}

export interface EvalEvent {
  type: "eval";
  schema_version: number;
  id: string;
  skill: string;
  selector: string;
  source?: string;
  agent: string;
  model: string;
  model_used: string;
  effort: string;
  prompt: string;
  folder: string;
  runs: number;
  started_at: string;
  duration_ms: number;
  checks: EvalCheck[];
  with: EvalSide;
  without: EvalSide;
  confidence: number | null;
  grading: EvalUsage;
}

export interface EvalRunEvent {
  type: "eval_run";
  schema_version: number;
  id: string;
  side: EvalSideName;
  run: number;
  state: EvalState;
  duration_ms: number;
  score: number | null;
}

export interface ErrorEvent {
  type: "error";
  schema_version: number;
  code: ErrorCode;
  message: string;
  hint?: string;
  skill?: string;
}

export interface ResultEvent {
  type: "result";
  schema_version: number;
  ok: boolean;
  summary?: string;
}

export interface LogEvent {
  type: "log";
  schema_version: number;
  level: LogLevel;
  message: string;
  skill?: string;
}

export interface InventoryEvent extends Inventory {
  type: "inventory";
  schema_version: number;
}

export interface DoctorEvent {
  type: "doctor";
  schema_version: number;
  check: string;
  status: DoctorStatus;
  detail: string;
  hint?: string;
}

export interface AdoptionEvent {
  type: "adoption";
  schema_version: number;
  name: string;
  tool: string;
  file: string;
  source?: string;
  subpath?: string;
  state: AdoptionState;
  reason?: string;
  problem?: AdoptionProblem;
  as?: string;
}

export interface FolderImportEvent {
  type: "folder_import";
  schema_version: number;
  name: string;
  folder: string;
  state: AdoptionState;
  action?: FolderImportAction;
  to?: string;
  source?: string;
  reason?: string;
  as?: string;
}

export interface UpdateCheckEvent {
  type: "update_check";
  schema_version: number;
  checked_at: string;
}

export interface StartupDoneEvent {
  type: "startup_done";
  schema_version: number;
}

export interface ListeningEvent {
  type: "listening";
  schema_version: number;
  url: string;
  token: string;
}

// Reserved by the contract and never emitted: known, and not rendered.
export interface OperationEvent {
  type: "operation";
  schema_version: number;
}
export interface FleetEvent {
  type: "fleet";
  schema_version: number;
}

// Every event type the app knows.
export type CliEvent =
  | VersionEvent
  | UpdateEvent
  | SettingsEvent
  | ConfigRemovalEvent
  | AgentEvent
  | MachineEvent
  | SourceEvent
  | SourceSkillEvent
  | ProgressEvent
  | LibrarySkillEvent
  | DiffEvent
  | SkillFileEvent
  | HistoryEvent
  | SkillVersionEvent
  | UpdateAvailableEvent
  | ConflictEvent
  | ExportEvent
  | ImportSkillEvent
  | PublishEvent
  | SetEvent
  | EvalAgentEvent
  | EvalConfidenceEvent
  | EvalEvent
  | EvalRunEvent
  | ErrorEvent
  | ResultEvent
  | LogEvent
  | InventoryEvent
  | DoctorEvent
  | AdoptionEvent
  | FolderImportEvent
  | UpdateCheckEvent
  | StartupDoneEvent
  | ListeningEvent
  | OperationEvent
  | FleetEvent;
export type CliEventType = CliEvent["type"];
export type EventOf<T extends CliEventType> = Extract<CliEvent, { type: T }>;

// The result of each method of serve's JSON-RPC.
export interface RunMethodResult {
  exit_code: number | null;
  cancelled: boolean;
  timed_out: boolean;
}

export interface RefreshMethodResult {
  instance_id: string;
  scan_counter: number;
}

export interface SearchMethodResult {
  instance_id: string;
  query: string;
  results: SearchResult[];
}

export interface ListingMethodResult {
  instance_id: string;
  source: string;
  commit?: string;
  skills: ListedSkill[];
}
