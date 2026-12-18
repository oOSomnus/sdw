use super::*;
use actions::{Args, Params};

// Only the last change on the specified record may be compensated.
// Never allow this path to replay an approval, stage transition or document.
pub fn apply(s: &mut Store, a: &Args, human: bool, actor: &str) -> Result<Value> {
    let cmd = a.need("cmd")?;
    let mut r = s.find(a.need("arg")?)?.clone();
    let base = a.need("base")?.parse::<u64>()?;
    ensure!(
        base == r.version,
        "Version conflict. Refresh and check the latest change."
    );
    match cmd {
        "undo" => {
            ensure!(
                r.actor == actor,
                "Only the original actor can undo this action"
            );
            ensure!(
                matches!(
                    r.event.as_str(),
                    "review resolve"
                        | "review reopen"
                        | "inbox done"
                        | "inbox reopen"
                        | "inbox read-item"
                        | "inbox unread"
                        | "inbox snooze"
                        | "inbox unsnooze"
                        | "record pin"
                        | "record unpin"
                        | "record archive"
                        | "record restore"
                        | "project unbind"
                        | "delivery unbind"
                        | "stream unbind"
                        | "config set"
                ),
                "Use the dedicated recovery action instead"
            );
            if base == 1 && r.kind == "config" {
                r.meta.clear()
            } else {
                let old = revision(s, &r, base - 1)?;
                r.status = old.status;
                r.meta = old.meta;
            }
        }
        "review withdraw" => {
            ensure!(human, "Only a human can withdraw a decision in sdw ui");
            ensure!(
                r.kind == "review"
                    && matches!(r.status.as_str(), "approved" | "rejected" | "changes")
                    && s.find(&r.parent)?.version == r.revision,
                "This decision is no longer current"
            );
            ensure!(
                !s.rows.iter().any(|v| v.kind == "review"
                    && v.parent == r.parent
                    && v.id != r.id
                    && v.revision >= r.revision
                    && v.status != "superseded"),
                "Newer review exists"
            );
            r.set("withdrawal", a.need("reason")?);
            r.status = "pending".into();
            r.body.clear();
        }
        "doc restore" => {
            ensure!(
                r.kind == "doc"
                    && s.find(&r.delivery)?.status != "closed"
                    && (r.stream.is_empty() || s.find(&r.stream)?.status != "closed"),
                "Open the delivery and workstream before restoring a document"
            );
            let v = a.need("revision")?.parse::<u64>()?;
            ensure!(v < base, "Choose an earlier version");
            r.body = revision(s, &r, v)?.body;
            r.set("restored", v);
            r.set("reason", a.need("reason")?);
        }
        "record archive" | "record restore" => {
            ensure!(
                matches!(r.kind.as_str(), "capture" | "report" | "knowledge"),
                "Unsupported archive target"
            );
            if cmd == "record archive" {
                r.set("archived", "yes")
            } else {
                r.meta.remove("archived");
            }
        }
        "record pin" | "record unpin" => {
            ensure!(r.kind == "delivery", "Expected delivery");
            if cmd == "record pin" {
                r.set("pinned", "yes")
            } else {
                r.meta.remove("pinned");
            }
        }
        "capture edit" => {
            ensure!(r.kind == "capture", "Expected capture");
            r.title = a.need("title")?.into();
            r.body = Params::get(a, "body").into();
        }
        _ => bail!("Unsupported recovery action"),
    }
    r.set("previous_version", base);
    Ok(json!(s.save(r, actor, cmd)?))
}
fn revision(s: &Store, r: &Row, version: u64) -> Result<Row> {
    let text: String = s.db.query_row(
        "SELECT data FROM history WHERE id=? AND version=?",
        (&r.id, version),
        |row| row.get(0),
    )?;
    Ok(serde_json::from_str(&text)?)
}
