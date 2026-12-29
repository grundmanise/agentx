// The Rust side hosts the window and supervises the CLI: it finds the CLI, reads the login shell's
// environment, keeps the serve child open and tells the page where serve's WebSocket door is; the
// page talks to serve on the door, and every command the app runs is a `run` request to serve
// (ADR 0022). It has no file, git or network code of its own beyond writing serve's log, reading
// its end back, the app's preferences, the `agentx` command's link, which it makes and removes when
// the user asks (cli_command.rs), the updater plugin, which checks for and installs the app's own
// updates (ADR 0019), and the PostHog SDK, which reports a panic of its own while the app's usage
// data setting is on (panic_reports.rs). It starts no program but the login shell, agentx and, when
// the user asks, the editor of their choice (ADR 0001, ADR 0013). Beside the command's link, Install
// may add one line to the login shell's startup file, so that its folder is on `PATH`. Its calls to the operating system beside that are the opener plugin,
// which shows a path selected in Finder (the file manager elsewhere) and opens a skill's file, or a
// file an agent is set up with, in the system's default application when the user asks, and the dialog plugin's open dialog, in
// which the user picks a snapshot to apply: it returns the path, and the app passes it to the CLI
// without reading the file.

#[cfg(target_os = "macos")]
mod app_menu;
mod app_update;
mod cli_command;
mod editor;
mod logfile;
mod panic_reports;
mod preferences;
mod shell;
pub mod supervisor;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use tauri::{Manager, RunEvent, State};
use tauri_plugin_opener::OpenerExt;

use supervisor::{Config, Door, End, Resolution, Supervisor};

type Sup<'a> = State<'a, Arc<Supervisor>>;

/// Where the CLI is, and how it was found.
#[tauri::command(rename_all = "snake_case")]
async fn cli_resolve(sup: Sup<'_>) -> Result<Resolution, String> {
    Ok(sup.resolution().await)
}

/// The CLI the app runs.
async fn app_cli(sup: &Supervisor) -> Option<PathBuf> {
    sup.resolution().await.path
}

/// The `agentx` command in a terminal: whether the app can install it, the first `agentx` on the
/// login shell's `PATH`, and whether the app's link is there.
#[tauri::command(rename_all = "snake_case")]
async fn cli_command(sup: Sup<'_>) -> Result<cli_command::CliCommand, String> {
    let env = sup.login_env().await;
    let home = home(&env)?;
    Ok(cli_command::state(
        app_cli(&sup).await.as_deref(),
        env.get("PATH").map(String::as_str),
        Some(&home),
        &home.join(cli_command::LINK),
    ))
}

/// The home folder, from the login shell's environment.
fn home(env: &HashMap<String, String>) -> Result<PathBuf, String> {
    env.get("HOME")
        .filter(|home| !home.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "HOME is not set".to_owned())
}

/// Links the app's CLI as the `agentx` command and puts its folder on the login shell's `PATH`.
/// When it put the folder there, the login shell's environment is read again, so the app finds
/// the command where a new terminal does.
#[tauri::command(rename_all = "snake_case")]
async fn cli_command_install(sup: Sup<'_>) -> Result<(), String> {
    let cli = app_cli(&sup).await.ok_or("the app found no CLI")?;
    let env = sup.login_env().await;
    let added = tauri::async_runtime::spawn_blocking(move || {
        let home = home(&env)?;
        cli_command::install(
            &cli,
            &cli_command::Login {
                home: &home,
                shell: env.get("SHELL").map(String::as_str),
                path: env.get("PATH").map(String::as_str),
                zdotdir: env.get("ZDOTDIR").map(std::path::Path::new),
            },
        )
    })
    .await
    .map_err(|err| err.to_string())??;
    if added {
        sup.refresh_login_env().await;
    }
    Ok(())
}

/// Removes the app's link to its CLI.
#[tauri::command(rename_all = "snake_case")]
async fn cli_command_remove(sup: Sup<'_>) -> Result<(), String> {
    let cli = app_cli(&sup).await.ok_or("the app found no CLI")?;
    let home = home(&sup.login_env().await)?;
    tauri::async_runtime::spawn_blocking(move || cli_command::remove(&cli, &home))
        .await
        .map_err(|err| err.to_string())?
}

/// Where serve's WebSocket door is, `{url, token}` as `/agentx-serve.json` answers in a browser.
/// The first call starts serve. A call while serve waits to be restarted starts the next child at
/// once and waits for its door. It answers that serve is not ready when a child ends, or cannot
/// start, before it names a door: the page asks again each time it connects.
#[tauri::command(rename_all = "snake_case")]
async fn serve_door(sup: Sup<'_>) -> Result<Door, String> {
    sup.inner().serve_door().await
}

/// How the serve whose door was `url` ended, for the page whose connection to it closed: its
/// reason and whether it failed; null when that serve still runs.
#[tauri::command(rename_all = "snake_case")]
async fn serve_end(sup: Sup<'_>, url: String) -> Result<Option<End>, String> {
    Ok(sup.serve_end(&url).await)
}

/// The path of the serve log file, which holds everything serve wrote to stderr.
#[tauri::command(rename_all = "snake_case")]
async fn serve_log_path(sup: Sup<'_>) -> Result<PathBuf, String> {
    Ok(sup.serve_log_path())
}

/// Whether serve logs at debug level. A change restarts the serve child.
#[tauri::command(rename_all = "snake_case")]
async fn serve_verbose(sup: Sup<'_>, on: bool) -> Result<(), String> {
    sup.serve_verbose(on).await;
    Ok(())
}

/// The app's preferences file, in the app's config directory.
fn preferences_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join(preferences::FILE_NAME))
        .map_err(|err| err.to_string())
}

/// What Settings shows of the app itself, in one answer.
#[derive(serde::Serialize)]
struct AppSettings {
    /// The app's preferences, or their defaults when none were saved.
    preferences: preferences::Preferences,
    /// The app's version.
    version: String,
    /// The update track the app follows while the preferences do not say.
    track_default: app_update::Track,
    /// The editors the app knows that are on this machine, in the order Settings lists them.
    editors: Vec<editor::Detected>,
}

/// The app's preferences, its version and the editors on this machine: all that the Editor and
/// Updates cards of Settings show, so one call fills both.
#[tauri::command(rename_all = "snake_case")]
async fn app_settings(app: tauri::AppHandle, sup: Sup<'_>) -> Result<AppSettings, String> {
    let version = app.package_info().version.to_string();
    Ok(AppSettings {
        preferences: preferences::read(&preferences_file(&app)?),
        track_default: app_update::Track::of(&version),
        version,
        editors: detected(&sup.login_env().await),
    })
}

/// Saves the app's preferences, replacing what was saved. A custom command saved here is a
/// program the app will run, with a skill's file as its last argument, when `editor_open` is
/// called.
#[tauri::command(rename_all = "snake_case")]
fn preferences_write(
    app: tauri::AppHandle,
    preferences: preferences::Preferences,
) -> Result<(), String> {
    preferences::write(&preferences_file(&app)?, &preferences).map_err(|err| err.to_string())
}

fn detected(env: &HashMap<String, String>) -> Vec<editor::Detected> {
    let platform = editor::Platform::current();
    let home = PathBuf::from(env.get("HOME").cloned().unwrap_or_default());
    editor::detect(
        platform,
        &home,
        env.get("PATH").map(String::as_str),
        |candidate| editor::is_launcher(platform, candidate),
    )
}

/// Opens the file or folder at `path` with the editor saved in the app's preferences: an editor the
/// app found, a command line or the system's default application, which for a folder is Finder or
/// the file manager. The path must be inside agentx home, which holds the library, as the CLI
/// resolves it from the login shell's environment, or in a folder of a skill or a plugin that
/// `agentx scan` finds, or, with `agent`, be one of the files `agentx agent show` declares for that
/// agent. The program comes from the saved preference, which the
/// webview writes through `preferences_write` when the user picks an editor or types a command, so
/// the editor command is as trusted as the webview itself.
#[tauri::command(rename_all = "snake_case")]
async fn editor_open(
    app: tauri::AppHandle,
    sup: Sup<'_>,
    path: String,
    agent: Option<String>,
) -> Result<(), String> {
    let env = sup.login_env().await;
    let file = PathBuf::from(&path);
    let allowed = match agent {
        Some(agent) => {
            let shown = sup.read(&["agent", "show", "--json", "--", &agent]).await?;
            editor::agent_files(&shown).contains(&file)
        }
        None => {
            editor::in_scope(&file, &editor::scope_roots(&env))
                || editor::in_scope(
                    &file,
                    &editor::scanned_folders(&sup.read(&["scan", "--json"]).await?),
                )
        }
    };
    if !allowed {
        return Err(format!("{path} is not a path the app may open"));
    }
    let platform = editor::Platform::current();
    let editor = preferences::read(&preferences_file(&app)?).editor;
    if editor == editor::Editor::System {
        if file.is_dir() {
            return app
                .opener()
                .reveal_item_in_dir(path)
                .map_err(|err| err.to_string());
        }
        if editor::opens_by_type(platform, &file) {
            let target = file.canonicalize().map_err(|err| err.to_string())?;
            return app
                .opener()
                .open_path(target.to_string_lossy(), None::<&str>)
                .map_err(|err| err.to_string());
        }
    }
    let words = editor::command_for(platform, &editor, &detected(&env), &file)?;
    editor::launch(&words, &env).await
}

/// Where serve's stderr is written: `~/Library/Logs/agentx` on macOS, `$XDG_STATE_HOME/agentx/logs`
/// elsewhere.
fn log_dir(env: &HashMap<String, String>) -> PathBuf {
    let home = PathBuf::from(env.get("HOME").cloned().unwrap_or_default());
    if cfg!(target_os = "macos") {
        return home.join("Library/Logs/agentx");
    }
    env.get("XDG_STATE_HOME")
        .filter(|dir| !dir.is_empty())
        .map_or_else(|| home.join(".local/state"), PathBuf::from)
        .join("agentx/logs")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(app_menu::build)
        .on_menu_event(app_menu::on_event);
    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(app_update::Found::default())
        .manage(app_update::Relaunch::default())
        .setup(|app| {
            let base_env: HashMap<String, String> = std::env::vars_os()
                .map(|(k, v)| {
                    (
                        k.to_string_lossy().into_owned(),
                        v.to_string_lossy().into_owned(),
                    )
                })
                .collect();
            let sup = Supervisor::new(Config {
                exe_dir: std::env::current_exe()
                    .ok()
                    .and_then(|exe| exe.parent().map(PathBuf::from)),
                log_dir: log_dir(&base_env),
                base_env,
                debug: cfg!(debug_assertions),
            });
            app.manage(sup);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            cli_resolve,
            cli_command,
            cli_command_install,
            cli_command_remove,
            serve_door,
            serve_end,
            serve_log_path,
            serve_verbose,
            app_settings,
            preferences_write,
            editor_open,
            app_update::app_update_check,
            app_update::app_update_install,
            app_update::app_restart,
            panic_reports::set_telemetry
        ])
        .build(tauri::generate_context!())
        .expect("error while building the agentx desktop app");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            let sup = app.state::<Arc<Supervisor>>().inner().clone();
            tauri::async_runtime::block_on(sup.shutdown());
            app_update::relaunch(app);
        }
    });
}
