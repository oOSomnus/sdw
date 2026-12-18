use actions::Args;
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
};
use store::{Row, Store};
mod actions;
mod context;
mod guide;
mod recovery;
mod server;
mod store;
use clap::{Arg, Command};
const GROUPS: &[(&str, &str, &str)] = &[
    ("record", "Manage saved items", "pin unpin archive restore"),
    (
        "delivery",
        "Manage deliveries",
        "list show bind unbind update",
    ),
    (
        "project",
        "Track repositories and engineering rules",
        "add list show bind unbind update worktrees",
    ),
    (
        "stream",
        "Coordinate workstreams",
        "add list show bind unbind",
    ),
    (
        "doc",
        "Read or revise documents",
        "list write read history show restore",
    ),
    (
        "stage",
        "Advance or revisit lifecycle stages",
        "advance back skip reopen close",
    ),
    (
        "decision",
        "Preserve choices, alternatives and rationale",
        "add list show",
    ),
    (
        "metric",
        "Set targets and compare actual outcomes",
        "add list show record",
    ),
    (
        "evidence",
        "Reference an observation or attach a file",
        "add list show",
    ),
    (
        "review",
        "Request human review and respond to feedback",
        "list show request comment reply resolve reopen",
    ),
    (
        "inbox",
        "Request input or evidence",
        "list add show answer done read-item snooze unread reopen unsnooze",
    ),
    (
        "knowledge",
        "Record engineering conventions",
        "add list show",
    ),
    ("report", "Save or export a report", "add list show"),
    (
        "activity",
        "Record changes, releases and inspect history",
        "add list show",
    ),
    (
        "config",
        "Customize ui, documents, gates and prompt",
        "show set",
    ),
];
fn cli() -> Command {
    let mut c=Command::new("sdw").version(env!("CARGO_PKG_VERSION")).about("Software Delivery Workspace · from intent to outcome")
 .arg_required_else_help(true).after_help("Begin: sdw start TITLE → sdw next → sdw guide plan\nUse sdw <command> --help for examples. All records stay local.");
    for (name, about) in [
        (
            "start",
            "Begin a delivery: sdw start TITLE [--mode quick|standard|extended]",
        ),
        ("status", "Restore context, decisions and outstanding work"),
        ("next", "Discover instructions and the next action"),
        ("guide", "Explore the playbook: sdw guide [stage]"),
        ("ui", "Start local review UI [--port 4321]"),
        ("search", "Search history: sdw search TEXT"),
        ("backup", "Create a portable SQLite backup: sdw backup PATH"),
        (
            "restore",
            "Restore backup into a fresh SDW_HOME: sdw restore PATH",
        ),
        (
            "undo",
            "Undo your most recent reversible change to ID --base VERSION",
        ),
        ("snapshot", "Export all records as JSON"),
    ] {
        c = c.subcommand(Command::new(name).about(about).arg(Arg::new("arg")))
    }
    c = c.subcommand(
        Command::new("capture")
            .about("Record a thought: sdw capture TEXT")
            .arg(Arg::new("arg"))
            .subcommands(
                ["add", "list", "convert", "show", "edit"]
                    .map(|k| Command::new(k).arg(Arg::new("arg"))),
            ),
    );
    for &(group, about, verbs) in GROUPS {
        let mut sub = Command::new(group).about(about).subcommand_required(true);
        if group == "stream" {
            sub = sub.visible_alias("workstream")
        }
        for verb in verbs.split_whitespace() {
            let sample = match (group, verb) {
                ("doc", "restore") => "ID --base VERSION --revision EARLIER_VERSION --reason TEXT",
                ("record", _) => "ID --base VERSION",
                ("doc", "write") => "NAME --file PATH|- [--base VERSION] (required for updates)",
                ("metric", "add") => "NAME --baseline VALUE --target VALUE [--window PERIOD]",
                ("metric", "record") => {
                    "ID --actual VALUE --source EVIDENCE_ID --result met|missed|unverified [--reason TEXT] (reason required for corrections)"
                }
                ("decision", "add") => "TITLE --reason TEXT [--alternatives TEXT]",
                ("review", "request") => {
                    "DOC_ID --base VERSION. Then wait for human review in sdw ui."
                }
                ("review", "comment") => "DOC_ID --base VERSION --body TEXT [--quote TEXT]",
                ("review", "reply") => "THREAD_ID --body TEXT",
                ("stage", "close") => "met|partial|missed|unverified [--reason TEXT]",
                ("stage", "back" | "reopen") => "STAGE --reason TEXT",
                ("stage", "skip") => "--reason TEXT",
                ("stream", "add") => "TITLE --project ID [--depends W-001,W-002] [--path REPO]",
                ("config", "set") => {
                    "--theme system|light|dark --ui en|zh-CN --documents en|zh-CN --prompt TEXT [--gates 'plan design build deploy']"
                }
                ("evidence", "add") => "TITLE --file PATH [--source TEXT]",
                ("inbox", "reopen" | "unread" | "unsnooze") => "ID [--base VERSION]",
                ("inbox", "answer") => "ID --body TEXT",
                ("inbox", "snooze") => "ID --until ISO_TIMESTAMP",
                ("activity", "add") => {
                    "TITLE [--commit SHA] [--pr URL] [--type TYPE] [--body TEXT]"
                }
                ("activity", "list") => {
                    "[--since ISO_TIMESTAMP] [--until ISO_TIMESTAMP] [--type TYPE]"
                }
                ("delivery" | "project", "update") => {
                    "ID --prompt TEXT [--mode quick|standard|extended]"
                }
                ("project", "add") => "TITLE [--path REPOSITORY] [--prompt TEXT]",
                ("inbox", "add") => {
                    "TITLE [--type question|decision|evidence|change|blocker] [--audience human|agent]"
                }
                (_, "bind" | "unbind") => "ID --path DIRECTORY_OR_FILE",
                (_, "add") => "TITLE [--body TEXT]",
                (_, "list") => "[--delivery ID]",
                (_, "advance") => "Check requirements and move to the next stage",
                _ => "ID or NAME",
            };
            sub = sub.subcommand(
                Command::new(verb)
                    .about(format!("sdw {group} {verb} {sample}"))
                    .arg(Arg::new("arg")),
            )
        }
        c = c.subcommand(sub)
    }
    for key in "category revision title theme delivery project stream mode actor path branch commit pr parent type source audience depends file body base quote reason alternatives baseline target actual result unit window since until ui documents prompt gates port".split_whitespace(){
 c=c.arg(Arg::new(key).long(key).global(true).hide(!matches!(key,"delivery"|"stream"|"project"|"actor"|"body"|"file"|"base")))
 }
    c.arg(
        Arg::new("json")
            .long("json")
            .global(true)
            .action(clap::ArgAction::SetTrue),
    )
}
#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let c = cli();
    if env::args().len() == 1 {
        println!(
            "SDW — Software Delivery Workspace\n\nStart here\n  sdw start TITLE   Begin a new delivery\n  sdw status        Recover context\n  sdw next          Get instructions and required actions\n  sdw capture TEXT  Save an idea\n\nLearn\n  sdw guide         Explore six delivery stages\n  sdw --help        Discover all commands\n  sdw ui            Start the local review UI"
        );
        return Ok(());
    }
    let matches = c.get_matches();
    let (name, m) = matches.subcommand().unwrap();
    let (cmd, m) = if let Some((op, child)) = m.subcommand() {
        (format!("{name} {op}"), child)
    } else {
        (name.to_string(), m)
    };
    let json = m.get_flag("json");
    let mut a: Args = m
        .ids()
        .filter(|id| id.as_str() != "json")
        .filter_map(|id| {
            m.try_get_one::<String>(id.as_str())
                .ok()
                .flatten()
                .map(|v| (id.to_string(), v.clone()))
        })
        .collect();
    a.insert("cmd".into(), cmd.clone());
    let path = PathBuf::from(a.get("arg").cloned().unwrap_or_default());
    match name {
        "ui" => {
            return server::serve(
                a.get("port")
                    .map(String::as_str)
                    .unwrap_or("4321")
                    .parse()?,
            )
            .await;
        }
        "backup" => {
            ensure!(!path.as_os_str().is_empty(), "Specify PATH");
            return Store::open()?.backup(&path);
        }
        "restore" => return store::restore(&path),
        _ => (),
    }
    let mut upload = None;
    if let Some(f) = a.remove("file") {
        let data = if f == "-" {
            std::io::read_to_string(std::io::stdin())?.into_bytes()
        } else {
            fs::read(&f)?
        };
        if cmd == "evidence add" {
            upload = Some(data);
            a.insert(
                "filename".into(),
                Path::new(&f)
                    .file_name()
                    .context("Invalid file")?
                    .to_string_lossy()
                    .into(),
            );
        } else {
            a.insert("body".into(), String::from_utf8(data)?);
        }
    }
    let mut s = Store::open()?;
    let value = match actions::run(&mut s, &a, false, upload.as_deref()) {
        Ok(value) => value,
        Err(err) if json => {
            eprintln!("{}", json!({"error":err.to_string(),"command":cmd}));
            std::process::exit(1)
        }
        Err(err) => return Err(err),
    };
    if json || name == "snapshot" {
        println!("{}", serde_json::to_string(&value)?)
    } else if let Some(text) = value.as_str() {
        println!("{text}")
    } else if matches!(cmd.as_str(), "doc read" | "report show") {
        println!(
            "{} v{}\n{}",
            value["id"].as_str().unwrap(),
            value["version"],
            value["body"].as_str().unwrap()
        )
    } else if let Some(id) = value["id"].as_str().filter(|_| !cmd.ends_with("show")) {
        let delivery = value["delivery"].as_str().unwrap_or("");
        let stream = value["stream"].as_str().unwrap_or("");
        let next = if name == "capture" {
            format!("sdw capture show {id}")
        } else if !stream.is_empty() {
            format!("sdw next --stream {stream}")
        } else if delivery.is_empty() {
            "sdw status".into()
        } else {
            format!("sdw next --delivery {delivery}")
        };
        println!(
            "{id} v{} · {}\nNext: {next}",
            value["version"],
            value["title"].as_str().unwrap_or("")
        );
    } else {
        println!("{}", serde_json::to_string_pretty(&value)?)
    }
    Ok(())
}
