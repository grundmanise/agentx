// The supervisor against a stub agentx serve: a shell script that writes serve's `listening` event,
// with a port of its own for each start and the profile variable and its arguments as the token,
// reads its stdin until it closes, sleeps or exits with the code each case needs. It runs through a stub login shell profile, so the cases
// also show what a child gets from the user's shell.

use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use agentx_desktop_lib::supervisor::{Config, Door, End, Supervisor};

const STUB: &str = r#"#!/bin/sh
case "$1" in
serve)
  echo "$*" >> "$STUB_DIR/starts"
  mode=$(cat "$STUB_DIR/serve-mode")
  echo '{"type":"log","schema_version":1,"level":"debug","message":"serve started"}' >&2
  if [ "$mode" = crash ]; then
    echo 'boom' >&2
    exit 1
  fi
  port=$((4000 + $(wc -l < "$STUB_DIR/starts")))
  printf '{"jsonrpc":"2.0","method":"event","params":{"stream":"stdout","event":{"type":"listening","schema_version":1,"url":"ws://127.0.0.1:%s/","token":"%s"}}}\n' "$port" "$AGENTX_STUB_PROFILE $*"
  printf '{"jsonrpc":"2.0","method":"event","params":{"stream":"stdout","event":{"type":"inventory","schema_version":1}}}\n'
  case "$mode" in
  listen)
    cat > /dev/null
    echo closed > "$STUB_DIR/stdin-closed"
    ;;
  listen-crash)
    sleep 0.2
    echo '{"type":"log","schema_version":1,"level":"error","message":"lost the store"}' >&2
    exit 3
    ;;
  stuck)
    sleep 60 &
    echo "$!" > "$STUB_DIR/grandchild"
    wait
    ;;
  esac
  ;;
esac
"#;

/// One supervisor over the stub, in a directory of its own.
struct Fixture {
    dir: PathBuf,
    sup: Arc<Supervisor>,
}

impl Fixture {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("agentx-sup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let bin = dir.join("bin");
        let home = dir.join("home");
        fs::create_dir_all(&bin).unwrap();
        fs::create_dir_all(&home).unwrap();
        let stub = bin.join("agentx");
        fs::write(&stub, STUB).unwrap();
        fs::set_permissions(&stub, fs::Permissions::from_mode(0o755)).unwrap();
        let base_env = HashMap::from([
            ("HOME".to_owned(), home.display().to_string()),
            ("SHELL".to_owned(), "/bin/bash".to_owned()),
            ("PATH".to_owned(), "/usr/bin:/bin".to_owned()),
            ("STUB_DIR".to_owned(), dir.display().to_string()),
        ]);
        let fixture = Fixture {
            sup: Supervisor::new(Config {
                exe_dir: Some(bin),
                base_env,
                log_dir: dir.join("logs"),
                debug: false,
            }),
            dir,
        };
        fixture.profile("from-profile");
        fixture
    }

    /// Sets the variable only the stub login shell profile exports.
    fn profile(&self, value: &str) {
        fs::write(
            self.dir.join("home/.bash_profile"),
            format!("export AGENTX_STUB_PROFILE={value}\n"),
        )
        .unwrap();
    }

    fn serve_mode(&self, mode: &str) {
        fs::write(self.dir.join("serve-mode"), mode).unwrap();
    }

    /// The command line of every serve child started so far.
    fn starts(&self) -> Vec<String> {
        fs::read_to_string(self.dir.join("starts"))
            .unwrap_or_default()
            .lines()
            .map(str::to_owned)
            .collect()
    }

    /// Asks for the door until it is open with `token`, as the page does after a drop.
    async fn door_with(&self, token: &str) -> Door {
        let start = Instant::now();
        loop {
            if let Ok(door) = self.sup.serve_door().await {
                if door.token == token {
                    return door;
                }
            }
            assert!(
                start.elapsed() < Duration::from_secs(10),
                "no door with token {token}"
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    fn grandchild(&self) -> u32 {
        fs::read_to_string(self.dir.join("grandchild"))
            .unwrap()
            .trim()
            .parse()
            .unwrap()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// Whether `pid` still runs. A zombie no parent has reaped yet counts as gone; on Linux, /proc says
/// which it is.
fn alive(pid: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(pid) else {
        return false;
    };
    // SAFETY: signal 0 sends nothing; it only checks that the process exists.
    let exists = unsafe { libc::kill(pid, 0) } == 0;
    exists
        && fs::read_to_string(format!("/proc/{pid}/stat")).map_or(true, |stat| {
            !stat
                .rsplit(')')
                .next()
                .is_some_and(|s| s.trim_start().starts_with('Z'))
        })
}

async fn gone(pid: u32) -> bool {
    for _ in 0..150 {
        if !alive(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    false
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_door_starts_one_serve_with_the_login_shell_environment_and_answers_its_door() {
    let f = Fixture::new("door");
    f.serve_mode("listen");
    let resolution = f.sup.resolution().await;
    assert_eq!(resolution.path, Some(f.dir.join("bin/agentx")));
    assert_eq!(serde_json::to_value(resolution.found).unwrap(), "bundled");

    let asks: Vec<_> = (0..8)
        .map(|_| {
            let sup = f.sup.clone();
            tokio::spawn(async move { sup.serve_door().await })
        })
        .collect();
    for ask in asks {
        assert_eq!(
            ask.await.unwrap().unwrap(),
            Door {
                url: "ws://127.0.0.1:4001/".to_owned(),
                token: "from-profile serve --json".to_owned(),
            }
        );
    }
    assert_eq!(f.starts(), ["serve --json"], "one serve child");
    // Its door is the same each time it is asked, in the shape of /agentx-serve.json.
    let door = f.sup.serve_door().await.unwrap();
    assert_eq!(
        serde_json::to_value(&door).unwrap(),
        serde_json::json!({"url": "ws://127.0.0.1:4001/", "token": "from-profile serve --json"})
    );
    f.sup.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_logs_its_stderr_and_ends_when_its_stdin_closes_with_the_window() {
    let f = Fixture::new("serve");
    f.serve_mode("listen");
    f.sup.serve_door().await.unwrap();
    f.sup.shutdown().await;
    assert_eq!(
        fs::read_to_string(f.dir.join("stdin-closed")).unwrap(),
        "closed\n"
    );
    let log = fs::read_to_string(f.dir.join("logs/serve.log")).unwrap();
    assert!(log.contains("serve started"), "{log}");
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_that_ends_is_not_ready_and_is_restarted_with_backoff_and_a_fresh_environment() {
    let f = Fixture::new("restart");
    f.serve_mode("crash");
    // A child that ends before it names its door: the answer says why, not the debug line.
    let refused = f.sup.serve_door().await.unwrap_err();
    assert_eq!(
        refused,
        "agentx serve is not ready: it exited with code 1: boom"
    );

    // Each child starts only after its delay.
    let mut started = vec![Instant::now()];
    while started.len() < 3 {
        if f.starts().len() > started.len() {
            started.push(Instant::now());
        }
        assert!(started[0].elapsed() < Duration::from_secs(10), "no restart");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    assert!(started[1] - started[0] >= Duration::from_millis(450));
    assert!(started[2] - started[1] >= Duration::from_millis(950));

    // The profile changed after the first child: the next one sees it.
    f.profile("after-restart");
    f.serve_mode("listen");
    f.door_with("after-restart serve --json").await;
    f.sup.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_door_during_the_restart_wait_starts_the_next_child_at_once() {
    let f = Fixture::new("door-in-wait");
    f.serve_mode("crash");
    assert!(f.sup.serve_door().await.is_err());
    f.serve_mode("listen");

    // The page asking during the wait does not wait for the delay.
    let asked = Instant::now();
    let door = f.sup.serve_door().await.unwrap();
    assert!(asked.elapsed() < Duration::from_millis(450), "{asked:?}");
    assert_eq!(door.url, "ws://127.0.0.1:4002/");
    // The wait ends without starting another child: the one started on request runs on.
    tokio::time::sleep(Duration::from_millis(1200)).await;
    assert_eq!(f.starts().len(), 2);
    assert_eq!(f.sup.serve_door().await.unwrap(), door);
    f.sup.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_end_says_how_the_serve_whose_door_closed_ended() {
    let f = Fixture::new("end");
    f.serve_mode("listen-crash");
    let door = f.sup.serve_door().await.unwrap();
    assert_eq!(
        f.sup.serve_end(&door.url).await,
        Some(End {
            reason: "agentx serve exited with code 3: lost the store".to_owned(),
            failed: true,
        })
    );

    // A serve the Debug output switch restarts was stopped by a signal, and did not fail.
    f.serve_mode("listen");
    let door = f.door_with("from-profile serve --json").await;
    f.sup.serve_verbose(true).await;
    assert_eq!(
        f.sup.serve_end(&door.url).await,
        Some(End {
            reason: "agentx serve was stopped by a signal".to_owned(),
            failed: false,
        })
    );
    f.sup.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn serve_verbose_restarts_serve_with_the_flag_and_both_children_write_the_log() {
    let f = Fixture::new("verbose");
    f.serve_mode("listen");
    assert_eq!(
        f.sup.serve_door().await.unwrap().token,
        "from-profile serve --json"
    );

    f.sup.serve_verbose(true).await;
    f.door_with("from-profile serve --verbose --json").await;
    // The same setting again changes nothing: the child keeps running.
    f.sup.serve_verbose(true).await;
    tokio::time::sleep(Duration::from_millis(700)).await;
    assert_eq!(f.starts(), ["serve --json", "serve --verbose --json"]);

    // What both children wrote to stderr is in the log, oldest first.
    let path = f.sup.serve_log_path();
    assert_eq!(path, f.dir.join("logs/serve.log"));
    let line = r#"{"type":"log","schema_version":1,"level":"debug","message":"serve started"}"#;
    assert_eq!(
        fs::read_to_string(path).unwrap(),
        format!("{line}\n{line}\n")
    );
    f.sup.shutdown().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_serve_that_does_not_end_with_its_stdin_is_killed_with_its_process_group() {
    let f = Fixture::new("stuck");
    f.serve_mode("stuck");
    f.sup.serve_door().await.unwrap();
    let start = Instant::now();
    while fs::read_to_string(f.dir.join("grandchild")).map_or(true, |s| s.trim().is_empty()) {
        assert!(start.elapsed() < Duration::from_secs(10), "no grandchild");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    let grandchild = f.grandchild();
    assert!(alive(grandchild));

    f.sup.shutdown().await;
    assert!(gone(grandchild).await, "the grandchild sleep still runs");
    assert_eq!(f.starts().len(), 1, "serve was not started again");
}
