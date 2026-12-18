use super::*;
use crate::guide::{GUIDE, guide};
pub type Args = BTreeMap<String, String>;
pub trait Params {
    fn get(&self, k: &str) -> &str;
    fn need(&self, k: &str) -> Result<&str>;
}
impl Params for Args {
    fn get(&self, k: &str) -> &str {
        self.get(k).map(String::as_str).unwrap_or("")
    }
    fn need(&self, k: &str) -> Result<&str> {
        let v = Params::get(self, k);
        ensure!(!v.trim().is_empty(), "Missing {k}");
        Ok(v)
    }
}
pub fn run(s: &mut Store, a: &Args, human: bool, upload: Option<&[u8]>) -> Result<Value> {
    let cmd = a.need("cmd")?;
    ensure!(
        upload.is_none() || cmd == "evidence add",
        "Unexpected upload"
    );
    let (group, op) = cmd.split_once(' ').unwrap_or((cmd, ""));
    let kind = if group == "workstream" {
        "stream"
    } else {
        group
    };
    let g = |k: &str| Params::get(a, k);
    let arg = g("arg");
    ensure!(
        human || !matches!(g("actor"), "human" | "external"),
        "Reserved actor"
    );
    if matches!(cmd, "start" | "config set" | "project add") {
        ensure!(
            g("delivery").is_empty() && g("stream").is_empty(),
            "This command is global"
        );
    }

    let actor = if human {
        "human"
    } else if g("actor").is_empty() {
        "agent"
    } else {
        g("actor")
    };
    if matches!(
        cmd,
        "undo" | "doc restore" | "review withdraw" | "capture edit"
    ) || group == "record"
    {
        return recovery::apply(s, a, human, actor);
    }
    if cmd == "guide" {
        let mut text = guide(arg)?;
        if let Some(cfg) = s.rows.iter().find(|r| r.kind == "config") {
            for key in ["prompt", arg] {
                if !cfg.get(key).is_empty() {
                    text.push('\n');
                    text.push_str(cfg.get(key))
                }
            }
        }
        return Ok(json!(text));
    }

    if human && cmd == "browse" {
        return context::browse(g("path"));
    }
    if cmd == "snapshot" {
        let actions: BTreeMap<_, _> = s
            .rows
            .iter()
            .filter(|r| matches!(r.kind.as_str(), "delivery" | "stream"))
            .map(|r| {
                (
                    &r.id,
                    guide::steps(s, r, if r.kind == "stream" { &r.id } else { "" }),
                )
            })
            .collect();
        return Ok(json!({"rows":s.rows,"events":s.history()?,"guide":GUIDE,"actions":actions}));
    }
    if cmd == "search" {
        let q = a.need("arg")?;
        let ids=s.db.prepare("SELECT DISTINCT id FROM history WHERE seq IN (SELECT rowid FROM search WHERE search MATCH ?) OR instr(lower(data),lower(?))>0")?.query_map((format!("\"{}\"",q.replace('"',"\"\"")),q),|r|r.get::<_,String>(0))?.collect::<rusqlite::Result<Vec<_>>>()?;
        return Ok(json!(
            s.rows
                .iter()
                .filter(|r| ids.contains(&r.id))
                .collect::<Vec<_>>()
        ));
    }
    if cmd == "config show" {
        return Ok(json!(
            s.rows
                .iter()
                .find(|r| r.kind == "config")
                .map(|r| &r.meta)
                .cloned()
                .unwrap_or_default()
        ));
    }
    let global = matches!(
        kind,
        "start" | "project" | "config" | "capture" | "knowledge"
    ) || matches!(
        cmd,
        "delivery list" | "inbox list" | "report list" | "activity list"
    );
    let by_id = matches!(
        op,
        "show"
            | "approve"
            | "changes"
            | "reject"
            | "reply"
            | "resolve"
            | "reopen"
            | "record"
            | "bind"
            | "unbind"
            | "convert"
            | "update"
            | "worktrees"
            | "answer"
            | "done"
            | "snooze"
            | "unread"
            | "unsnooze"
            | "read-item"
            | "request"
            | "comment"
    ) && kind != "stage";
    let (d, w) = if by_id {
        let t = s.find(arg)?;
        (t.delivery.clone(), t.stream.clone())
    } else if global && g("delivery").is_empty() && g("stream").is_empty() {
        Default::default()
    } else {
        context::resolve(s, a)?
    };
    let scope = if w.is_empty() { &d } else { &w };
    let current = s.find(scope).ok().cloned();
    let stage = current
        .as_ref()
        .map(|r| r.stage.clone())
        .unwrap_or_default();
    if cmd == "status" || cmd == "next" {
        let Some(c) = current else {
            return Ok(json!({"next":"Run sdw start TITLE or sdw delivery list"}));
        };
        let n = guide::next(s, &c, &w)?;
        if cmd == "next" {
            return Ok(n);
        }
        return Ok(
            json!({"current":c,"guide":n,"records":s.rows.iter().filter(|r|r.delivery==d||r.kind=="project").collect::<Vec<_>>() }),
        );
    }
    if op == "list" {
        let rows = if kind == "activity" {
            s.history()?
        } else {
            s.rows.clone()
        };
        return Ok(json!(
            rows.iter()
                .filter(|r| (d.is_empty() || d == r.delivery)
                    && (w.is_empty() || w == r.stream || w == r.id)
                    && (g("since").is_empty() || r.time.as_str() >= g("since"))
                    && (g("until").is_empty() || r.time.as_str() <= g("until"))
                    && (g("project").is_empty() || r.project == g("project"))
                    && (g("type").is_empty() || r.get("type") == g("type") || r.kind == g("type"))
                    && match kind {
                        "activity" => true,
                        "review" => matches!(r.kind.as_str(), "review" | "comment" | "reply"),
                        "inbox" => matches!(r.kind.as_str(), "inbox" | "review" | "comment"),
                        _ => r.kind == kind,
                    })
                .collect::<Vec<_>>()
        ));
    }
    if cmd == "project worktrees" {
        let p = s.find(arg)?;
        ensure!(p.kind == "project", "Expected a project");
        return Ok(json!(
            p.meta
                .iter()
                .filter(|(k, _)| k.starts_with("repo-"))
                .map(|(_, root)| context::worktrees(Path::new(root)))
                .collect::<Vec<_>>()
        ));
    }
    if op == "show" {
        return Ok(json!(s.find(arg)?));
    }
    ensure!(
        global || !d.is_empty(),
        "No active delivery. Run sdw start TITLE or pass --delivery ID"
    );
    let mut r = Row {
        kind: kind.into(),
        delivery: d.clone(),
        stream: w.clone(),
        project: g("project").into(),
        title: arg.into(),
        body: g("body").into(),
        stage: stage.clone(),
        status: "open".into(),
        parent: g("parent").into(),
        ..Default::default()
    };
    if r.project.is_empty()
        && let Some(c) = &current
    {
        r.project = c.project.clone()
    }
    for k in [
        "mode",
        "reason",
        "category",
        "alternatives",
        "source",
        "type",
        "baseline",
        "target",
        "unit",
        "window",
        "depends",
        "prompt",
        "quote",
        "before",
        "after",
        "hash",
        "filename",
        "branch",
        "commit",
        "pr",
        "audience",
    ] {
        if a.contains_key(k) {
            r.set(k, g(k))
        }
    }
    let check_base = |r: &Row| -> Result<()> {
        ensure!(
            g("base") == r.version.to_string(),
            "Version conflict. Read {} again and supply --base {}",
            r.id,
            r.version
        );
        Ok(())
    };
    if let Some(c) = &current
        && c.status == "closed"
        && matches!(
            cmd,
            "doc write" | "metric add" | "metric record" | "stream add" | "decision add"
        )
    {
        bail!(
            "Reopen this delivery before changing its outcomes: sdw stage reopen maintain --reason TEXT"
        )
    }
    let mut superseded = Vec::new();
    let mut event = cmd;
    match cmd {
        "start" | "capture convert" => {
            if cmd == "capture convert" {
                let q = s.find(arg)?;
                ensure!(q.kind == "capture", "Expected capture");
                r.title = q.title.clone();
                r.body = q.body.clone();
                r.parent = q.id.clone()
            }
            r.kind = "delivery".into();
            r.stage = "plan".into();
            r.status = "active".into();
            if r.get("mode").is_empty() {
                r.set("mode", "standard")
            }
            ensure!(
                matches!(r.get("mode"), "quick" | "standard" | "extended"),
                "Invalid mode"
            );
        }
        "project add" => {}
        "stream add" | "workstream add" => {
            ensure!(
                s.find(a.need("project")?)?.kind == "project",
                "Invalid project"
            );
            for id in g("depends").split(',').filter(|x| !x.is_empty()) {
                let dep = s.find(id)?;
                ensure!(
                    dep.kind == "stream" && dep.delivery == d,
                    "Invalid dependency"
                )
            }
            ensure!(w.is_empty(), "Create workstreams with --delivery ID");
            r.stream.clear();
            r.stage = "build".into();
            r.status = "active".into();
        }
        "project bind" | "delivery bind" | "stream bind" | "project unbind" | "delivery unbind"
        | "stream unbind" => {
            r = s.find(arg)?.clone();
            ensure!(r.kind == kind, "Wrong object");
            if a.contains_key("base") {
                check_base(&r)?
            }
            if op == "unbind" {
                context::unbind(&mut r, a.need("path")?)?
            }
            if op == "bind" && kind == "delivery" && a.contains_key("project") {
                r.project = g("project").to_string();
            }
        }
        "config set" => {
            if let Some(old) = s.rows.iter().find(|x| x.kind == "config") {
                if a.contains_key("base") {
                    check_base(old)?
                }
                r = old.clone()
            }
            r.title = "Preferences".into();
            for key in [
                "theme",
                "ui",
                "documents",
                "prompt",
                "gates",
                "plan",
                "design",
                "build",
                "test",
                "deploy",
                "maintain",
            ] {
                if a.contains_key(key) {
                    if matches!(key, "ui" | "documents") {
                        ensure!(matches!(g(key), "en" | "zh-CN"), "Expected en or zh-CN")
                    }
                    if key == "theme" {
                        ensure!(
                            matches!(g(key), "system" | "light" | "dark"),
                            "Invalid theme"
                        );
                    }
                    if key == "gates" {
                        for stage in g(key).split_whitespace() {
                            guide::index(stage)?;
                        }
                    }
                    r.set(key, g(key))
                }
            }
        }
        "delivery update" | "project update" => {
            r = s.find(arg)?.clone();
            ensure!(r.kind == kind, "Wrong object");
            if a.contains_key("prompt") {
                r.set("prompt", g("prompt"))
            }
            if a.contains_key("mode") {
                ensure!(
                    matches!(g("mode"), "quick" | "standard" | "extended"),
                    "Invalid mode"
                );
                r.set("mode", g("mode"))
            }
        }
        "stage advance" | "stage skip" | "stage back" | "stage reopen" | "stage close" => {
            r = current.context("Unknown scope")?;
            let n = guide::index(&stage)?;
            if !g("base").is_empty() {
                check_base(&r)?;
            }
            if op == "reopen" || op == "back" {
                ensure!(
                    (op == "reopen") == (r.status == "closed"),
                    "Check the latest stage status"
                );
                a.need("reason")?;
                let dest = guide::index(arg)?;
                ensure!(dest <= n, "Cannot move forward");
                r.stage = arg.into();
                r.status = "active".into();
                r.meta.remove("outcome");
            } else {
                ensure!(r.status != "closed", "Already closed");
                if op == "skip" {
                    ensure!(
                        !guide::gated(s, &r),
                        "Approval stages cannot be skipped. Complete the review and advance."
                    );
                    a.need("reason")?;
                    ensure!(
                        !s.rows.iter().any(|v| v.delivery == d
                            && v.kind == "review"
                            && matches!(v.status.as_str(), "pending" | "changes" | "rejected")
                            && (w.is_empty() || v.stream == w || v.stream.is_empty())),
                        "Resolve outstanding reviews before skipping"
                    );
                } else {
                    let tasks = guide::required(s, &r, &w);
                    ensure!(tasks.is_empty(), "{}", tasks.join("\n"))
                }
                if op == "close" {
                    ensure!(
                        n == 5 && matches!(arg, "met" | "partial" | "missed" | "unverified"),
                        "At maintain use sdw stage close met|partial|missed|unverified"
                    );
                    if arg != "met" {
                        a.need("reason")?;
                    }
                    if arg == "met" && w.is_empty() {
                        ensure!(
                            !s.rows.iter().any(|v| v.delivery == d
                                && v.kind == "metric"
                                && v.status != "met"),
                            "Metrics not met"
                        )
                    }
                    r.set("outcome", arg);
                    r.status = "closed".into();
                } else {
                    ensure!(n < 5, "Use sdw stage close");
                    r.stage = guide::STAGES[n + 1].into()
                }
            }
            r.set("reason", g("reason"));
            r.set("previous_version", r.version)
        }
        "doc write" | "doc read" | "doc history" => {
            let name = arg.trim_end_matches(".md");
            ensure!(
                !name.is_empty()
                    && name
                        .chars()
                        .all(|c| c.is_alphanumeric() || c == '-' || c == '_'),
                "Use a simple document name"
            );
            r.title = name.into();
            if let Some(old) = s
                .rows
                .iter()
                .find(|x| x.kind == "doc" && x.delivery == d && x.stream == w && x.title == name)
            {
                if op == "history" {
                    return Ok(json!(
                        s.history()?
                            .into_iter()
                            .filter(|h| h.id == old.id)
                            .collect::<Vec<_>>()
                    ));
                }
                if op == "read" {
                    return Ok(json!(old));
                }
                check_base(old)?;
                r = old.clone();
            } else {
                ensure!(op == "write" && g("base").is_empty(), "Document not found")
            }
            r.body = a.need("body")?.into();
        }
        "review request" | "review comment" => {
            let doc = s.find(arg)?.clone();
            ensure!(doc.kind == "doc", "Expected document ID");
            check_base(&doc)?;
            r.parent = doc.id.clone();
            r.revision = doc.version;
            r.title = doc.title.clone();
            if op == "comment" {
                a.need("body")?;
                r.kind = "comment".into()
            } else {
                ensure!(
                    !s.rows.iter().any(|v| v.parent == doc.id
                        && v.kind == "review"
                        && v.revision == doc.version
                        && v.status == "approved"),
                    "Version already approved"
                );
                for mut old in s.rows.clone().into_iter().filter(|v| {
                    v.parent == doc.id
                        && v.kind == "review"
                        && matches!(v.status.as_str(), "changes" | "pending" | "rejected")
                }) {
                    ensure!(
                        old.revision != doc.version || old.status != "pending",
                        "Already pending"
                    );
                    old.status = "superseded".into();
                    superseded.push(old);
                }
                r.status = "pending".into()
            }
        }
        "review approve" | "review changes" | "review reject" => {
            ensure!(human, "Human review required. Open sdw ui.");
            r = s.find(arg)?.clone();
            ensure!(
                r.kind == "review"
                    && r.status == "pending"
                    && s.find(&r.parent)?.version == r.revision,
                "Stale review"
            );
            if a.contains_key("base") {
                check_base(&r)?
            }
            if op != "approve" {
                a.need("body")?;
            }
            r.meta.remove("withdrawal");
            r.status = match op {
                "approve" => "approved",
                "reject" => "rejected",
                _ => "changes",
            }
            .into();
            r.body = g("body").into();
        }
        "review reply" => {
            let p = s.find(arg)?;
            ensure!(p.kind == "comment" || p.kind == "review", "Not a thread");
            r.kind = "reply".into();
            r.parent = arg.into();
            r.revision = p.revision;
            r.body = a.need("body")?.into();
        }
        "review resolve" | "review reopen" | "inbox answer" | "inbox done" | "inbox read-item"
        | "inbox snooze" | "inbox reopen" | "inbox unsnooze" | "inbox unread" => {
            r = s.find(arg)?.clone();
            ensure!(
                r.kind == if kind == "review" { "comment" } else { "inbox" },
                "Wrong object"
            );
            if a.contains_key("base") {
                check_base(&r)?
            }
            match op {
                "unread" => {
                    r.meta.remove("read");
                }
                "unsnooze" => {
                    r.meta.remove("until");
                }
                "answer" => {
                    r.set("answer", a.need("body")?);
                    r.status = "resolved".into()
                }
                "read-item" => r.set("read", "yes"),
                "snooze" => r.set("until", a.need("until")?),
                "reopen" => {
                    r.status = "open".into();
                    r.meta.remove("until");
                    r.meta.remove("read");
                }
                _ => r.status = "resolved".into(),
            }
        }
        "metric add" => {
            a.need("baseline")?;
            a.need("target")?;
        }
        "metric record" => {
            r = s.find(arg)?.clone();
            ensure!(r.kind == "metric", "Not a metric");
            if a.contains_key("base") {
                check_base(&r)?
            }
            if r.status != "open" {
                r.set("correction", a.need("reason")?);
            }
            let result = a.need("result")?;
            ensure!(
                matches!(result, "met" | "missed" | "unverified"),
                "Invalid result"
            );
            for key in ["reason", "actual", "source"] {
                r.meta.remove(key);
            }
            if result == "unverified" {
                r.set("reason", a.need("reason")?)
            } else {
                let proof = s.find(a.need("source")?)?;
                ensure!(
                    proof.kind == "evidence" && proof.delivery == d,
                    "Expected evidence from this delivery"
                );
                r.set("actual", a.need("actual")?);
                r.set("source", proof.id.clone())
            }
            r.status = result.into();
        }
        "decision add" => {
            a.need("reason")?;
            if let Ok(old) = s.find(&r.parent)
                && old.kind == "decision"
            {
                ensure!(old.delivery == r.delivery, "Select the original delivery");
                ensure!(
                    !s.rows
                        .iter()
                        .any(|v| v.kind == "decision" && v.parent == old.id),
                    "Decision already superseded"
                );
                r.set("supersedes", &old.id);
            }
            r.status = "accepted".into()
        }
        "evidence add" => {
            if let Some(bytes) = upload {
                r.set("hash", store::hash(bytes));
            } else if !r.get("hash").is_empty() {
                let exists: bool = s.db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM blobs WHERE hash=?)",
                    [r.get("hash")],
                    |row| row.get(0),
                )?;
                ensure!(exists, "Unknown attachment");
            }
            ensure!(
                !r.body.trim().is_empty()
                    || !r.get("hash").is_empty()
                    || !r.get("source").is_empty(),
                "Supply --source, --body or --file"
            );
        }
        "capture" | "capture add" | "knowledge add" | "report add" | "activity add"
        | "inbox add" => {}
        _ => bail!("Unknown action {cmd}"),
    }
    ensure!(!r.title.trim().is_empty(), "Title required");
    if matches!(
        cmd,
        "start"
            | "project add"
            | "stream add"
            | "workstream add"
            | "delivery bind"
            | "stream bind"
            | "project bind"
    ) {
        let path = g("path");
        if op == "bind" && path.is_empty() {
            ensure!(
                kind == "delivery" && a.contains_key("project"),
                "Missing path"
            );
        } else if !human || !path.is_empty() {
            if human {
                ensure!(
                    Path::new(path).is_absolute() || path.starts_with("~/") || path == "~",
                    "Enter an absolute local path"
                );
            }
            context::bind(&mut r, path, g("branch"))?;
        }
    }
    if cmd == "start" && r.project.is_empty() && !r.get("root").is_empty() {
        let matches: Vec<_> = s
            .rows
            .iter()
            .filter(|p| {
                p.kind == "project"
                    && context::project_match(p, r.get("repo"), Path::new(r.get("root")))
            })
            .collect();
        if matches.len() == 1 {
            r.project = matches[0].id.clone()
        }
    }
    if !r.project.is_empty() {
        ensure!(s.find(&r.project)?.kind == "project", "Invalid project")
    }
    if !r.parent.is_empty() {
        s.find(&r.parent)?;
    }
    if cmd == "capture" {
        event = "capture add"
    }
    let out = s.save_batch(r, actor, event, superseded, upload)?;
    Ok(json!(out))
}
