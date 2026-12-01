// The `agentx` command in a terminal. The app runs the CLI inside its bundle (ADR 0007), which a
// disk image install leaves off `PATH`. On demand, Settings links it as `/usr/local/bin/agentx`,
// which macOS puts on every shell's `PATH`, and removes that link again. A folder the user cannot
// write asks for an administrator's password through macOS's own prompt. The link points into the
// app, so it follows the app's updates. Only macOS offers it: a `.deb` puts the command on `PATH`
// itself, and an AppImage's CLI lives in a folder that goes when the app quits.

use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::Command;

use serde::Serialize;

/// Where Install puts the link.
pub const LINK: &str = "/usr/local/bin/agentx";

/// The first `agentx` on `PATH`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct OnPath {
    /// Its path, with `~` for the home folder.
    pub path: String,
    /// Whether it runs the app's own CLI, as the link and Homebrew's cask do.
    pub ours: bool,
}

/// What Settings shows of the `agentx` command.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CliCommand {
    /// Whether the app can install the command: on macOS, with its CLI inside it.
    pub supported: bool,
    /// The first `agentx` on the login shell's `PATH`.
    pub first: Option<OnPath>,
    /// Whether `LINK` is the app's link, which Remove removes.
    pub linked: bool,
}

/// Whether `path` is a file a shell would run.
fn is_executable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

/// `path` with `~` for `home`.
fn tilde(path: &Path, home: Option<&Path>) -> String {
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(rest) => format!("~/{}", rest.display()),
        None => path.display().to_string(),
    }
}

/// The command's state, for the app's CLI `bundled`, the login shell's `path` and `home`, and the
/// link at `link`.
pub fn state(
    bundled: Option<&Path>,
    path: Option<&str>,
    home: Option<&Path>,
    link: &Path,
) -> CliCommand {
    let target = bundled.and_then(|cli| cli.canonicalize().ok());
    let runs_ours = |candidate: &Path| {
        target
            .as_ref()
            .is_some_and(|target| candidate.canonicalize().ok().as_ref() == Some(target))
    };
    let first = path
        .unwrap_or_default()
        .split(':')
        .filter(|dir| !dir.is_empty())
        .map(|dir| Path::new(dir).join("agentx"))
        .find(|candidate| is_executable(candidate))
        .map(|found| OnPath {
            ours: runs_ours(&found),
            path: tilde(&found, home),
        });
    CliCommand {
        supported: cfg!(target_os = "macos") && target.is_some(),
        first,
        linked: link.is_symlink() && runs_ours(link),
    }
}

/// Puts `script` in an AppleScript string literal.
fn applescript_string(script: &str) -> String {
    format!("\"{}\"", script.replace('\\', "\\\\").replace('"', "\\\""))
}

/// Puts `arg` in single quotes for `sh`.
fn shell_quote(arg: &Path) -> String {
    format!("'{}'", arg.to_string_lossy().replace('\'', r"'\''"))
}

/// Runs `script` in `sh` as an administrator, after macOS's password prompt. A cancelled prompt
/// fails with "canceled", which the app does not report.
fn as_admin(script: &str) -> Result<(), String> {
    let out = Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(format!(
            "do shell script {} with administrator privileges",
            applescript_string(script)
        ))
        .output()
        .map_err(|err| err.to_string())?;
    if out.status.success() {
        return Ok(());
    }
    let err = String::from_utf8_lossy(&out.stderr);
    if err.contains("-128") {
        return Err("canceled".into());
    }
    Err(err.trim().to_owned())
}

/// Whether `link` runs something other than `cli`: a file, or a link to one. The app's own link
/// and a link to nothing, such as one into an app that moved, are not.
fn foreign(link: &Path, cli: &Path) -> bool {
    link.exists() && link.canonicalize().ok() != cli.canonicalize().ok()
}

/// Links `link` to `cli`. It replaces the app's own link or a link to nothing, never another
/// agentx.
fn link_to(cli: &Path, link: &Path) -> io::Result<()> {
    if foreign(link, cli) {
        return Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            format!("{} is another agentx. Remove it first", link.display()),
        ));
    }
    if let Some(dir) = link.parent() {
        std::fs::create_dir_all(dir)?;
    }
    if link.is_symlink() {
        std::fs::remove_file(link)?;
    }
    std::os::unix::fs::symlink(cli, link)
}

/// Links `LINK` to the app's CLI `cli`, as an administrator when the user cannot write its folder.
/// `link_to` refuses another agentx before it writes anything, so the administrator's `ln` only
/// ever replaces what `link_to` would.
pub fn install(cli: &Path) -> Result<(), String> {
    let link = Path::new(LINK);
    match link_to(cli, link) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => as_admin(&format!(
            "mkdir -p /usr/local/bin && ln -sfn {} {LINK}",
            shell_quote(cli)
        )),
        Err(err) => Err(err.to_string()),
    }
}

/// Removes `LINK` when it is the app's link, as an administrator when the user cannot write its
/// folder.
pub fn remove(cli: &Path) -> Result<(), String> {
    let link = Path::new(LINK);
    if !state(Some(cli), None, None, link).linked {
        return Err(format!("{LINK} is not the app's link"));
    }
    match std::fs::remove_file(link) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == io::ErrorKind::PermissionDenied => {
            as_admin(&format!("rm -f {LINK}"))
        }
        Err(err) => Err(err.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn executable(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    #[test]
    fn the_state_names_the_first_agentx_on_path_and_the_link() {
        let dir = std::env::temp_dir().join(format!("agentx-cli-command-{}", std::process::id()));
        let cli = dir.join("agentx.app/Contents/MacOS/agentx");
        let (brew, local, link) = (
            dir.join("brew"),
            dir.join("local"),
            dir.join("local/agentx"),
        );
        executable(&cli);
        std::fs::create_dir_all(&brew).unwrap();
        std::fs::create_dir_all(&local).unwrap();
        let path = format!("{}:{}", brew.display(), local.display());

        let none = state(Some(&cli), Some(&path), Some(&dir), &link);
        assert_eq!(none.first, None);
        assert!(!none.linked);
        assert_eq!(none.supported, cfg!(target_os = "macos"));

        link_to(&cli, &link).unwrap();
        let linked = state(Some(&cli), Some(&path), Some(&dir), &link);
        assert_eq!(
            linked.first,
            Some(OnPath {
                path: "~/local/agentx".into(),
                ours: true
            })
        );
        assert!(linked.linked);

        executable(&brew.join("agentx"));
        let shadowed = state(Some(&cli), Some(&path), Some(&dir), &link);
        assert_eq!(
            shadowed.first,
            Some(OnPath {
                path: "~/brew/agentx".into(),
                ours: false
            })
        );
        assert!(shadowed.linked);

        std::fs::remove_file(brew.join("agentx")).unwrap();
        std::fs::write(brew.join("agentx"), "not executable").unwrap();
        assert_eq!(
            state(Some(&cli), Some(&path), Some(&dir), &link).first,
            Some(OnPath {
                path: "~/local/agentx".into(),
                ours: true
            })
        );

        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(dir.join("gone/agentx"), &link).unwrap();
        link_to(&cli, &link).unwrap();
        assert!(state(Some(&cli), Some(&path), Some(&dir), &link).linked);

        let other = dir.join("other/agentx");
        executable(&other);
        std::fs::remove_file(&link).unwrap();
        std::os::unix::fs::symlink(&other, &link).unwrap();
        assert!(link_to(&cli, &link).is_err());
        assert_eq!(std::fs::read_link(&link).unwrap(), other);

        std::fs::remove_file(&link).unwrap();
        executable(&link);
        assert!(link_to(&cli, &link).is_err());
        assert!(!state(Some(&cli), Some(&path), Some(&dir), &link).linked);

        assert!(!state(None, Some(&path), Some(&dir), &link).supported);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn scripts_quote_the_path() {
        assert_eq!(
            shell_quote(Path::new("/Apps/it's.app/agentx")),
            r"'/Apps/it'\''s.app/agentx'"
        );
        assert_eq!(applescript_string(r#"ln "a\b""#), r#""ln \"a\\b\"""#);
    }
}
