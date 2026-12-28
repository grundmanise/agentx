// The CLI's process supervisor: the one serve child the window keeps open. Serve opens its
// WebSocket door on a free port of 127.0.0.1 and writes one `listening` event on stdout, with the
// door's url and token; the page asks for them with `serve_door` each time it connects, and talks
// to serve on the door itself (ADR 0022). The supervisor keeps the door serve last named, clears it
// when serve exits and starts serve again after a delay. It knows nothing about Tauri.
//
// The child gets the login shell's environment, runs in a process group of its own and is stopped
// by signalling that group, so the git and the helpers it started stop with it. Its stdin stays
// open, and unwritten, while the window is: serve ends when it closes. Its stderr goes to the
// serve log.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{mpsc, watch, Notify};

use crate::logfile::RotatingLog;
use crate::shell::{self, Found};

/// How long the output a child left in its pipes is read after it exits. A grandchild that keeps
/// a pipe open must not hold the exit back.
const DRAIN: Duration = Duration::from_secs(1);
/// How long closing the window waits for serve to end after its stdin closes.
const SERVE_STOP: Duration = Duration::from_secs(3);
/// How long `serve_door` waits for a child to name its door: as long as the app's startup checks
/// wait for a command.
const DOOR_WAIT: Duration = Duration::from_secs(30);
/// How long `serve_end` waits for the child whose door the page lost to be seen to end.
const END_WAIT: Duration = Duration::from_secs(3);
/// The serve restart backoff: the first delay, the cap, and how long a child must have run for
/// the next delay to start from the first again.
const BACKOFF_FIRST: Duration = Duration::from_millis(500);
const BACKOFF_CAP: Duration = Duration::from_secs(30);
const BACKOFF_RESET: Duration = Duration::from_secs(60);

/// The serve log: 5 files of 5 MB.
const LOG_NAME: &str = "serve.log";
const LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;
const LOG_FILES: usize = 5;

pub struct Config {
    /// The directory of the app's executable, where a release build puts the CLI.
    pub exe_dir: Option<PathBuf>,
    /// The app's own environment. The login shell starts from it, and children get it when the
    /// shell cannot be read.
    pub base_env: HashMap<String, String>,
    /// Where serve's stderr is written.
    pub log_dir: PathBuf,
    /// A debug build, which also looks for the CLI on the login shell's `PATH`.
    pub debug: bool,
}

/// What the frontend learns about the CLI before running it.
#[derive(Clone, Debug, Serialize)]
pub struct Resolution {
    /// The CLI's path; absent when none was found.
    pub path: Option<PathBuf>,
    pub found: Option<Found>,
}

/// Where serve's door is, as its `listening` event says: what `serve_door` answers, in the shape of
/// the development server's `/agentx-serve.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Door {
    pub url: String,
    pub token: String,
}

/// How a serve child ended, as `serve_end` answers.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct End {
    /// How it ended, with the last stderr line it wrote that is no debug line.
    pub reason: String,
    /// Whether it exited with a code other than 0. One a signal stopped, as the Debug output
    /// switch's restart does, did not fail.
    pub failed: bool,
}

/// The serve child's door, as `serve_door` finds it.
#[derive(Clone, Debug)]
enum DoorState {
    /// A child runs and has not named its door yet.
    Starting,
    Open(Door),
    /// No child runs, and why: the last one ended or could not start, or none was started yet.
    Closed(String),
}

/// The stream a line of a child's output came on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Stream {
    Stdout,
    Stderr,
}

/// The login shell's environment and the CLI found on its `PATH`.
struct Shell {
    env: HashMap<String, String>,
    cli: Option<(PathBuf, Found)>,
}

#[derive(Default)]
struct ServeState {
    pid: Option<u32>,
    stdin: Option<ChildStdin>,
    running: bool,
    stopping: bool,
}

pub struct Supervisor {
    config: Config,
    shell: tokio::sync::Mutex<Option<Arc<Shell>>>,
    serve: tokio::sync::Mutex<ServeState>,
    serve_running: watch::Sender<bool>,
    door: watch::Sender<DoorState>,
    /// Wakes the restart wait: the window closes, or the page asks for the door.
    serve_wake: Notify,
    /// The door of the last child that ended, and how it ended.
    last_end: Mutex<Option<(Option<String>, End)>>,
    /// Whether serve children run with `--verbose`.
    serve_verbose: AtomicBool,
    log: Mutex<RotatingLog>,
}

impl Supervisor {
    pub fn new(config: Config) -> Arc<Self> {
        let log = RotatingLog::new(config.log_dir.clone(), LOG_NAME, LOG_MAX_BYTES, LOG_FILES);
        Arc::new(Supervisor {
            config,
            shell: tokio::sync::Mutex::new(None),
            serve: tokio::sync::Mutex::new(ServeState::default()),
            serve_running: watch::Sender::new(false),
            door: watch::Sender::new(DoorState::Closed("it has not started".to_owned())),
            serve_wake: Notify::new(),
            last_end: Mutex::new(None),
            serve_verbose: AtomicBool::new(false),
            log: Mutex::new(log),
        })
    }

    /// The login shell's environment, captured on first use.
    async fn shell(&self) -> Arc<Shell> {
        let mut shell = self.shell.lock().await;
        if let Some(shell) = &*shell {
            return shell.clone();
        }
        let captured = Arc::new(self.capture().await);
        *shell = Some(captured.clone());
        captured
    }

    /// Captures the login shell's environment again.
    async fn refresh_shell(&self) -> Arc<Shell> {
        let mut shell = self.shell.lock().await;
        let captured = Arc::new(self.capture().await);
        *shell = Some(captured.clone());
        captured
    }

    async fn capture(&self) -> Shell {
        let base = &self.config.base_env;
        let env = match base.get("SHELL").filter(|s| !s.is_empty()) {
            None => {
                eprintln!("warning: SHELL is not set; the CLI gets the app's own environment");
                base.clone()
            }
            Some(sh) => match shell::capture(sh, base, shell::CAPTURE_TIMEOUT).await {
                Ok(env) => env,
                Err(err) => {
                    eprintln!("warning: {err}; the CLI gets the app's own environment");
                    base.clone()
                }
            },
        };
        let cli = shell::resolve(
            self.config.exe_dir.as_deref(),
            env.get("PATH").map(String::as_str),
            self.config.debug,
        );
        Shell { env, cli }
    }

    /// The login shell's environment, which the serve child gets: an editor the app starts gets
    /// it too, so that it finds what the user's terminal finds.
    pub async fn login_env(&self) -> HashMap<String, String> {
        self.shell().await.env.clone()
    }

    /// Reads the login shell's environment again, after a change to the user's shell profile.
    pub async fn refresh_login_env(&self) {
        self.refresh_shell().await;
    }

    /// Where the CLI is, and how it was found.
    pub async fn resolution(&self) -> Resolution {
        let shell = self.shell().await;
        Resolution {
            path: shell.cli.as_ref().map(|(path, _)| path.clone()),
            found: shell.cli.as_ref().map(|(_, found)| *found),
        }
    }

    /// What one run of the CLI that only reads wrote to stdout. An exit code other than 0 is an
    /// error.
    pub async fn read(&self, args: &[&str]) -> Result<String, String> {
        let shell = self.shell().await;
        let args: Vec<String> = args.iter().map(|arg| (*arg).to_owned()).collect();
        let output = self
            .command(&shell, &args)?
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output()
            .await
            .map_err(|err| err.to_string())?;
        if !output.status.success() {
            return Err(ended(output.status.code(), None));
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }

    fn command(&self, shell: &Shell, args: &[String]) -> Result<Command, String> {
        let (cli, _) = shell
            .cli
            .as_ref()
            .ok_or("agentx was not found next to the app or on PATH")?;
        let mut cmd = Command::new(cli);
        cmd.args(args)
            .env_clear()
            .envs(&shell.env)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0);
        Ok(cmd)
    }

    /// Where serve's door is: the url and token of the `listening` event of the child that runs.
    /// The first call starts serve. It may be called often and at once: the calls take the serve
    /// lock in turn, and only the first starts a child. While the child that runs has not named
    /// its door yet, it waits for it. While serve waits to be restarted after an exit, the next
    /// child is started at once, since the page waits for it: the restart loop keeps its delay for
    /// the next restart nobody asked for. A child that ends before it names its door, or cannot
    /// start, is answered as serve not ready, and why.
    pub async fn serve_door(self: &Arc<Self>) -> Result<Door, String> {
        let mut door = self.door.subscribe();
        let restarting = {
            let mut state = self.serve.lock().await;
            if !state.running {
                let shell = self.shell().await;
                let child = self.spawn_serve(&shell, &mut state)?;
                state.running = true;
                self.serve_running.send_replace(true);
                tokio::spawn(self.clone().keep_serving(child));
                false
            } else if !state.stopping && matches!(*door.borrow_and_update(), DoorState::Closed(_)) {
                self.serve_wake.notify_one();
                true
            } else {
                false
            }
        };
        let named = tokio::time::timeout(DOOR_WAIT, async {
            if restarting {
                door.changed().await?;
            }
            door.wait_for(|d| !matches!(d, DoorState::Starting))
                .await
                .map(|state| state.clone())
        })
        .await;
        let state = match named {
            Ok(Ok(state)) => state,
            _ => DoorState::Starting,
        };
        match state {
            DoorState::Open(door) => Ok(door),
            DoorState::Closed(why) => Err(format!("agentx serve is not ready: {why}")),
            DoorState::Starting => Err(format!(
                "agentx serve is not ready: it named no door in {}s",
                DOOR_WAIT.as_secs()
            )),
        }
    }

    /// How the serve child whose door is `url` ended, once it has: the page asks when its
    /// connection to that door closes, which it may see before the supervisor sees the child end.
    /// None when that child still runs after a while, as when only the connection closed.
    pub async fn serve_end(&self, url: &str) -> Option<End> {
        let mut door = self.door.subscribe();
        let _ = tokio::time::timeout(
            END_WAIT,
            door.wait_for(|d| !matches!(d, DoorState::Open(open) if open.url == url)),
        )
        .await;
        match &*self.last_end.lock().unwrap() {
            Some((Some(ended), end)) if ended == url => Some(end.clone()),
            _ => None,
        }
    }

    /// Whether serve logs at debug level (`--verbose`), which its log file then holds. A change
    /// stops the child that runs, and the supervisor starts the next one with the new setting, as
    /// after any exit.
    pub async fn serve_verbose(&self, on: bool) {
        if self.serve_verbose.swap(on, Ordering::SeqCst) == on {
            return;
        }
        let state = self.serve.lock().await;
        if state.running && !state.stopping {
            if let Some(pid) = state.pid {
                signal_group(pid, libc::SIGTERM);
            }
        }
    }

    /// The serve log file being written, which may not exist yet.
    pub fn serve_log_path(&self) -> PathBuf {
        self.log.lock().unwrap().current()
    }

    fn spawn_serve(&self, shell: &Shell, state: &mut ServeState) -> Result<Child, String> {
        let mut args = vec!["serve".to_owned()];
        if self.serve_verbose.load(Ordering::SeqCst) {
            args.push("--verbose".to_owned());
        }
        args.push("--json".to_owned());
        let mut child = self
            .command(shell, &args)?
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|err| format!("agentx: {err}"))?;
        state.pid = child.id();
        state.stdin = child.stdin.take();
        self.door.send_replace(DoorState::Starting);
        Ok(child)
    }

    /// Watches the serve child and restarts it with backoff until the window closes.
    async fn keep_serving(self: Arc<Self>, mut child: Child) {
        let mut delay = BACKOFF_FIRST;
        loop {
            let started = Instant::now();
            let (url, code, how) = self.watch_serve(&mut child).await;
            if started.elapsed() >= BACKOFF_RESET {
                delay = BACKOFF_FIRST;
            }
            {
                let mut state = self.serve.lock().await;
                state.pid = None;
                state.stdin = None;
                let end = End {
                    reason: format!("agentx serve {how}"),
                    failed: code.is_some_and(|code| code != 0),
                };
                *self.last_end.lock().unwrap() = Some((url, end));
                self.door
                    .send_replace(DoorState::Closed(format!("it {how}")));
                if state.stopping {
                    self.serve_ended(&mut state);
                    return;
                }
            }
            match self.restart(&mut delay).await {
                Some(next) => child = next,
                None => return,
            }
        }
    }

    /// Waits `delay`, then starts a new serve child, doubling the delay up to the cap each time.
    /// A child that cannot start is tried again, and `serve_door` answers why meanwhile. Returns
    /// None once the window is closing.
    async fn restart(&self, delay: &mut Duration) -> Option<Child> {
        loop {
            let wait = tokio::time::sleep(*delay);
            *delay = (*delay * 2).min(BACKOFF_CAP);
            // Closing the window ends the wait early, and so does the page asking for the door,
            // which then waits for the next child.
            tokio::select! {
                () = wait => {}
                () = self.serve_wake.notified() => {}
            }
            if self.stopped(&mut *self.serve.lock().await) {
                return None;
            }
            // The environment is captured again, so that a change to the user's shell profile
            // reaches the next child.
            let shell = self.refresh_shell().await;
            let mut state = self.serve.lock().await;
            if self.stopped(&mut state) {
                return None;
            }
            match self.spawn_serve(&shell, &mut state) {
                Ok(child) => return Some(child),
                Err(err) => {
                    self.door.send_replace(DoorState::Closed(err));
                }
            }
        }
    }

    /// Whether the window is closing; if so, no child is started again.
    fn stopped(&self, state: &mut ServeState) -> bool {
        if state.stopping {
            self.serve_ended(state);
        }
        !state.running
    }

    fn serve_ended(&self, state: &mut ServeState) {
        state.running = false;
        state.stopping = false;
        self.serve_running.send_replace(false);
    }

    /// Reads the serve child's output until it exits, and returns the url of its door, if it
    /// named one, its exit code and how it ended. The `listening` event, the one line serve
    /// writes on stdout once its door is open, opens its door. Its stderr goes to the log, whole,
    /// so that the warnings and the debug lines can be read back after the fact; its last line
    /// that is no debug line says why it ended.
    async fn watch_serve(&self, child: &mut Child) -> (Option<String>, Option<i32>, String) {
        let mut last = None;
        let mut url = None;
        let mut lines = read_lines(child);
        let mut record = |stream, text: String| match stream {
            Stream::Stdout => {
                if let Some(door) = door_of(&text) {
                    url = Some(door.url.clone());
                    self.door.send_replace(DoorState::Open(door));
                }
            }
            Stream::Stderr => {
                self.log.lock().unwrap().write_line(&text);
                if !text.trim().is_empty() && !is_debug(&text) {
                    last = Some(text);
                }
            }
        };
        let mut open = true;
        let status = loop {
            tokio::select! {
                line = lines.recv(), if open => match line {
                    Some((stream, text)) => record(stream, text),
                    None => open = false,
                },
                status = child.wait() => break status,
            }
        };
        drain(&mut lines, &mut record).await;
        let code = status.ok().and_then(|s| s.code());
        (url, code, ended(code, last.as_deref()))
    }

    /// Stops serve when the window closes: its stdin is closed, on which it stops the runs in
    /// progress and exits, and its process group is killed if it has not within 3s.
    pub async fn shutdown(&self) {
        let pid = {
            let mut state = self.serve.lock().await;
            if !state.running {
                return;
            }
            state.stopping = true;
            state.stdin = None;
            state.pid
        };
        self.serve_wake.notify_one();
        let mut running = self.serve_running.subscribe();
        let ended = tokio::time::timeout(SERVE_STOP, running.wait_for(|r| !r)).await;
        if ended.is_err() {
            if let Some(pid) = pid {
                signal_group(pid, libc::SIGKILL);
            }
        }
    }
}

/// Reads the child's stdout and stderr, each line tagged with its stream, in the order they
/// arrive.
fn read_lines(child: &mut Child) -> mpsc::UnboundedReceiver<(Stream, String)> {
    let (tx, rx) = mpsc::unbounded_channel();
    if let Some(out) = child.stdout.take() {
        tokio::spawn(forward(out, Stream::Stdout, tx.clone()));
    }
    if let Some(err) = child.stderr.take() {
        tokio::spawn(forward(err, Stream::Stderr, tx));
    }
    rx
}

async fn forward(
    pipe: impl AsyncRead + Unpin,
    stream: Stream,
    tx: mpsc::UnboundedSender<(Stream, String)>,
) {
    let mut reader = BufReader::new(pipe);
    let mut buf = Vec::new();
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf).await {
            Ok(0) | Err(_) => return,
            Ok(_) => {
                let text = String::from_utf8_lossy(&buf);
                let text = text.trim_end_matches(['\n', '\r']).to_owned();
                if tx.send((stream, text)).is_err() {
                    return;
                }
            }
        }
    }
}

/// Reads what the child left in its pipes after it exited.
async fn drain(
    lines: &mut mpsc::UnboundedReceiver<(Stream, String)>,
    record: &mut impl FnMut(Stream, String),
) {
    let _ = tokio::time::timeout(DRAIN, async {
        while let Some((stream, text)) = lines.recv().await {
            record(stream, text);
        }
    })
    .await;
}

/// The door a line of serve's stdout names, when it is the `listening` event.
fn door_of(line: &str) -> Option<Door> {
    let event: Value = serde_json::from_str(line).ok()?;
    if event["type"] != "listening" {
        return None;
    }
    serde_json::from_value(event).ok()
}

/// Whether a stderr line is a log event at the debug level.
fn is_debug(line: &str) -> bool {
    serde_json::from_str::<Value>(line).is_ok_and(|event| event["level"] == "debug")
}

/// How a child ended, with the last stderr line it wrote: the message of a log event, or the
/// line as it is.
fn ended(code: Option<i32>, last: Option<&str>) -> String {
    let how = code.map_or_else(
        || "was stopped by a signal".to_owned(),
        |code| format!("exited with code {code}"),
    );
    let Some(line) = last else {
        return how;
    };
    let words = serde_json::from_str::<Value>(line)
        .ok()
        .and_then(|event| event["message"].as_str().map(str::to_owned))
        .unwrap_or_else(|| line.to_owned());
    format!("{how}: {words}")
}

/// Sends `signal` to the process group `pid` leads. A group that is gone is not an error.
pub(crate) fn signal_group(pid: u32, signal: i32) {
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        // SAFETY: killpg only sends a signal; the group was started by this process.
        unsafe {
            libc::killpg(pid, signal);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn door_of_reads_the_listening_event_alone() {
        let listening =
            r#"{"type":"listening","schema_version":8,"url":"ws://127.0.0.1:4000/","token":"t0k"}"#;
        assert_eq!(
            door_of(listening),
            Some(Door {
                url: "ws://127.0.0.1:4000/".to_owned(),
                token: "t0k".to_owned(),
            })
        );
        let error =
            r#"{"type":"error","schema_version":8,"code":"refused","message":"cannot listen"}"#;
        assert_eq!(door_of(error), None);
        assert_eq!(door_of("listening: ws://127.0.0.1:4000/"), None);
    }

    #[test]
    fn ended_says_how_and_the_last_words() {
        assert_eq!(ended(Some(1), Some("boom")), "exited with code 1: boom");
        assert_eq!(
            ended(
                Some(2),
                Some(r#"{"type":"log","level":"error","message":"git is missing"}"#)
            ),
            "exited with code 2: git is missing"
        );
        assert_eq!(ended(None, None), "was stopped by a signal");
    }
}
