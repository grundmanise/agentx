// The `agentx` command in a terminal. The app runs the CLI inside its bundle (ADR 0007), which a
// disk image install leaves off `PATH`. On demand, Settings links it as `~/.local/bin/agentx`, the
// user's own folder for commands, so no administrator is needed, and removes that link again.
// macOS leaves that folder off `PATH`, so Install adds it to the login shell's startup file when the
// shell does not have it yet. The link points into the app, so it follows the app's updates. Only
// macOS offers it: a `.deb` puts the command on `PATH` itself, and an AppImage's CLI lives in a
// folder that goes when the app quits.

use std::io::{self, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// Where Install puts the link, in the home folder.
pub const LINK: &str = ".local/bin/agentx";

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
    /// Whether the app can install the command: on macOS, once it found its CLI.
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

/// Whether `dir` is a folder on `path`.
fn on_path(dir: &Path, path: Option<&str>) -> bool {
    path.unwrap_or_default()
        .split(':')
        .any(|entry| Path::new(entry) == dir)
}

/// The startup file of the login shell `shell` that puts `~/.local/bin` on `PATH`, and the line
/// that does it. zsh reads `.zshenv` in every shell, login or not;
/// bash reads the first of its login files; fish reads every file in `conf.d`.
fn startup_file(
    home: &Path,
    shell: Option<&str>,
    zdotdir: Option<&Path>,
) -> (PathBuf, &'static str) {
    const POSIX: &str = r#"export PATH="$HOME/.local/bin:$PATH""#;
    match shell.and_then(|sh| Path::new(sh).file_name()?.to_str()) {
        Some("zsh") => (zdotdir.unwrap_or(home).join(".zshenv"), POSIX),
        Some("bash") => (
            [".bash_profile", ".bash_login", ".profile"]
                .iter()
                .map(|name| home.join(name))
                .find(|file| file.exists())
                .unwrap_or_else(|| home.join(".bash_profile")),
            POSIX,
        ),
        Some("fish") => (
            home.join(".config/fish/conf.d/agentx.fish"),
            "contains $HOME/.local/bin $PATH; or set -gx PATH $HOME/.local/bin $PATH",
        ),
        _ => (home.join(".profile"), POSIX),
    }
}

/// Appends `line` to `file`, unless it has the line already.
fn add_line(file: &Path, line: &str) -> io::Result<()> {
    let text = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(err) if err.kind() == io::ErrorKind::NotFound => String::new(),
        Err(err) => return Err(err),
    };
    if text.lines().any(|have| have.trim() == line) {
        return Ok(());
    }
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let gap = match text.chars().last() {
        None => "",
        Some('\n') => "\n",
        Some(_) => "\n\n",
    };
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(file)?
        .write_all(format!("{gap}# Added by agentx\n{line}\n").as_bytes())
}

/// The login shell's variables that Install reads.
pub struct Login<'a> {
    pub home: &'a Path,
    pub shell: Option<&'a str>,
    pub path: Option<&'a str>,
    pub zdotdir: Option<&'a Path>,
}

/// Links `LINK` in the home folder to the app's CLI `cli`, and puts its folder on the login
/// shell's `PATH` when it is not there. Answers whether it put the folder on `PATH`, which only a
/// new terminal window sees.
pub fn install(cli: &Path, login: &Login) -> Result<bool, String> {
    let link = login.home.join(LINK);
    link_to(cli, &link).map_err(|err| err.to_string())?;
    let dir = link.parent().unwrap_or(login.home);
    if on_path(dir, login.path) {
        return Ok(false);
    }
    let (file, line) = startup_file(login.home, login.shell, login.zdotdir);
    add_line(&file, line).map_err(|err| format!("{}: {err}", file.display()))?;
    Ok(true)
}

/// Removes `LINK` in `home` when it is the app's link.
pub fn remove(cli: &Path, home: &Path) -> Result<(), String> {
    let link = home.join(LINK);
    if !state(Some(cli), None, None, &link).linked {
        return Err(format!("{} is not the app's link", link.display()));
    }
    std::fs::remove_file(&link).map_err(|err| err.to_string())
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
    fn install_puts_the_folder_on_path_once() {
        let home = std::env::temp_dir().join(format!("agentx-cli-path-{}", std::process::id()));
        let cli = home.join("agentx.app/Contents/MacOS/agentx");
        executable(&cli);
        let bin = home.join(".local/bin");
        let line = r#"export PATH="$HOME/.local/bin:$PATH""#;
        let zsh = |path: Option<&str>| {
            install(
                &cli,
                &Login {
                    home: &home,
                    shell: Some("/bin/zsh"),
                    path,
                    zdotdir: None,
                },
            )
        };

        std::fs::write(home.join(".zshenv"), "export EDITOR=vi").unwrap();
        assert!(zsh(Some("/usr/bin:/bin")).unwrap());
        assert!(zsh(Some("/usr/bin:/bin")).unwrap());
        assert_eq!(
            std::fs::read_to_string(home.join(".zshenv")).unwrap(),
            format!("export EDITOR=vi\n\n# Added by agentx\n{line}\n")
        );
        assert_eq!(std::fs::read_link(bin.join("agentx")).unwrap(), cli);

        let on = format!("{}/:/usr/bin", bin.display());
        std::fs::remove_file(home.join(".zshenv")).unwrap();
        assert!(!zsh(Some(&on)).unwrap());
        assert!(!home.join(".zshenv").exists());

        remove(&cli, &home).unwrap();
        assert!(!bin.join("agentx").is_symlink());
        assert!(remove(&cli, &home).is_err());
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn each_shell_gets_its_own_startup_file() {
        let home = std::env::temp_dir().join(format!("agentx-cli-shells-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let zdot = home.join("zdot");
        assert_eq!(
            startup_file(&home, Some("/bin/zsh"), None).0,
            home.join(".zshenv")
        );
        assert_eq!(
            startup_file(&home, Some("/bin/zsh"), Some(&zdot)).0,
            zdot.join(".zshenv")
        );
        assert_eq!(
            startup_file(&home, Some("/bin/bash"), None).0,
            home.join(".bash_profile")
        );
        std::fs::write(home.join(".profile"), "").unwrap();
        assert_eq!(
            startup_file(&home, Some("/bin/bash"), None).0,
            home.join(".profile")
        );
        assert_eq!(
            startup_file(&home, Some("/opt/homebrew/bin/fish"), None).0,
            home.join(".config/fish/conf.d/agentx.fish")
        );
        assert_eq!(startup_file(&home, None, None).0, home.join(".profile"));
        std::fs::remove_dir_all(&home).unwrap();
    }
}
