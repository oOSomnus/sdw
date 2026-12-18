use super::*;
use fs2::FileExt;
use rusqlite::Connection;
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Row {
    pub id: String,
    pub kind: String,
    pub delivery: String,
    pub stream: String,
    pub project: String,
    pub title: String,
    pub body: String,
    pub status: String,
    pub parent: String,
    pub stage: String,
    pub actor: String,
    pub time: String,
    pub version: u64,
    pub revision: u64,
    pub event: String,
    pub meta: BTreeMap<String, String>,
}
impl Row {
    pub fn get(&self, k: &str) -> &str {
        self.meta.get(k).map(String::as_str).unwrap_or("")
    }
    pub fn set(&mut self, k: &str, v: impl ToString) {
        self.meta.insert(k.into(), v.to_string());
    }
}
pub fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn home() -> PathBuf {
    if let Some(h) = env::var_os("SDW_HOME") {
        return h.into();
    }
    env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env::var_os("HOME").expect("Set SDW_HOME")).join(".local/share")
        })
        .join("sdw")
}
pub struct Store {
    pub db: Connection,
    pub rows: Vec<Row>,
    _lock: fs::File,
}
fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    fs::create_dir_all(path.parent().unwrap())?;
    let temp = path.with_file_name(uuid::Uuid::new_v4().to_string());
    if let Err(e) = fs::write(&temp, data).and_then(|_| fs::rename(&temp, path)) {
        let _ = fs::remove_file(temp);
        return Err(e.into());
    }
    Ok(())
}
fn validate_path(r: &Row) -> Result<()> {
    for value in [&r.id, &r.delivery, &r.stream] {
        ensure!(
            value.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "Invalid record path"
        )
    }
    if r.kind == "doc" {
        ensure!(
            !r.title.is_empty()
                && r.title.len() <= 252
                && r.title
                    .chars()
                    .all(|c| c.is_alphanumeric() || c == '-' || c == '_'),
            "Invalid document name"
        )
    }
    Ok(())
}
fn file(root: &Path, r: &Row) -> PathBuf {
    let base = if r.delivery.is_empty() {
        "knowledge".to_string()
    } else {
        format!("deliveries/{}", r.delivery)
    };
    let mut dir = root.join(base).join(&r.stream);
    if r.kind == "report" {
        dir = dir.join("reports");
    }
    dir.join(format!(
        "{}.md",
        if r.kind == "doc" { &r.title } else { &r.id }
    ))
}
fn private_dir(dir: &Path) -> Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.recursive(true).create(dir)?;
    Ok(())
}
fn revision(root: &Path, r: &Row) -> Result<()> {
    atomic(
        &root.join(format!("revisions/{}/{}.md", r.id, r.version)),
        r.body.as_bytes(),
    )
}
impl Store {
    pub fn open() -> Result<Self> {
        let dir = home();
        private_dir(&dir)?;
        let lock = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join("workspace.lock"))?;
        lock.lock_exclusive()?;
        let db = Connection::open(dir.join("sdw.db"))?;
        let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        ensure!(version <= 1, "Workspace requires a newer version of SDW");
        if version == 0 {
            let populated: bool = db.query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table')",
                [],
                |r| r.get(0),
            )?;
            if populated {
                db.backup(
                    "main",
                    dir.join(format!("before-v1-{}.db", uuid::Uuid::new_v4())),
                    None,
                )?;
            }
            db.execute_batch("PRAGMA journal_mode=WAL;
 BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS history(seq INTEGER PRIMARY KEY,id TEXT,version INTEGER,data TEXT,UNIQUE(id,version));
 CREATE INDEX IF NOT EXISTS events ON history(id,seq);
 CREATE TABLE IF NOT EXISTS blobs(hash TEXT PRIMARY KEY,data BLOB);
 CREATE TABLE IF NOT EXISTS mirrors(id TEXT PRIMARY KEY,digest TEXT);
 CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(content, tokenize='trigram');
 PRAGMA user_version=1; COMMIT;")?;
        }
        let rows=db.prepare("SELECT data FROM history WHERE seq IN (SELECT max(seq) FROM history GROUP BY id) ORDER BY seq")?.query_map([],|r|r.get::<_,String>(0))?.map(|r|Ok(serde_json::from_str(&r?)?)).collect::<Result<Vec<Row>>>()?;
        let mut s = Self {
            db,
            rows,
            _lock: lock,
        };
        s.sync()?;
        Ok(s)
    }
    pub fn history(&self) -> Result<Vec<Row>> {
        self.db
            .prepare("SELECT data FROM history ORDER BY seq")?
            .query_map([], |r| r.get::<_, String>(0))?
            .map(|r| Ok(serde_json::from_str(&r?)?))
            .collect()
    }
    pub fn find(&self, id: &str) -> Result<&Row> {
        self.rows
            .iter()
            .find(|r| r.id == id)
            .with_context(|| format!("Unknown ID: {id}"))
    }
    pub fn save(&mut self, r: Row, actor: &str, event: &str) -> Result<Row> {
        self.save_batch(r, actor, event, vec![], None)
    }
    pub fn save_batch(
        &mut self,
        mut r: Row,
        actor: &str,
        event: &str,
        mut changes: Vec<Row>,
        upload: Option<&[u8]>,
    ) -> Result<Row> {
        if r.id.is_empty() {
            let prefix = match r.kind.as_str() {
                "delivery" => "D",
                "project" => "P",
                "doc" => "A",
                "stream" => "W",
                "metric" => "M",
                "decision" => "DEC",
                "review" => "R",
                "evidence" => "E",
                "comment" => "C",
                "capture" => "Q",
                "inbox" => "I",
                "report" => "REP",
                "knowledge" => "K",
                "config" => "CFG",
                "reply" => "MSG",
                "activity" => "LOG",
                _ => bail!("Unknown record kind"),
            };
            r.id = format!(
                "{}-{:03}",
                prefix,
                self.rows.iter().filter(|v| v.kind == r.kind).count() + 1
            );
            if r.kind == "delivery" {
                r.delivery = r.id.clone()
            }
        }
        let root = home();
        let mirrored = matches!(r.kind.as_str(), "doc" | "knowledge" | "report");
        if mirrored {
            validate_path(&r)?;
            if r.kind == "doc" {
                ensure!(
                    !self.rows.iter().any(|v| v.kind == "doc"
                        && v.id != r.id
                        && v.delivery == r.delivery
                        && v.stream == r.stream
                        && v.title.to_lowercase() == r.title.to_lowercase()),
                    "Document name conflicts with another mirror"
                );
                if r.version == 0 {
                    ensure!(
                        !file(&root, &r).try_exists()?,
                        "Document file already exists"
                    );
                }
            }
        }
        let tx = self.db.transaction()?;
        changes.push(r);
        let (last, prior) = changes.split_last_mut().unwrap();
        for old in prior {
            append(&tx, old, actor, "supersede")?;
        }
        append(&tx, last, actor, event)?;
        if let Some(bytes) = upload {
            let h = last.get("hash");
            tx.execute("INSERT OR IGNORE INTO blobs VALUES(?,?)", (h, bytes))?;
            atomic(&root.join("attachments").join(h), bytes)?;
        }
        if mirrored {
            let path = file(&root, last);
            if actor != "external" && path.try_exists()? {
                let existing = fs::read_to_string(&path)
                    .context("Repair the unreadable Markdown mirror before writing")?;
                ensure!(
                    self.rows
                        .iter()
                        .any(|old| old.id == last.id && old.body == existing),
                    "Markdown changed during save. Read the latest revision and retry"
                );
            }
            tx.execute(
                "INSERT OR REPLACE INTO mirrors VALUES(?,?)",
                (&last.id, hash(last.body.as_bytes())),
            )?;
            revision(&root, last)?;
            if actor != "external" {
                atomic(&path, last.body.as_bytes())?;
            }
        }
        if let Err(error) = tx.commit() {
            if upload.is_some() {
                let h = last.get("hash");
                let unused: bool = self.db.query_row(
                    "SELECT NOT EXISTS(SELECT 1 FROM blobs WHERE hash=?)",
                    [h],
                    |r| r.get(0),
                )?;
                if unused {
                    let _ = fs::remove_file(root.join("attachments").join(h));
                }
            }
            return Err(error.into());
        }
        let out = last.clone();
        self.rows.retain(|v| !changes.iter().any(|c| c.id == v.id));
        self.rows.extend(changes);
        Ok(out)
    }
    fn sync(&mut self) -> Result<()> {
        for r in self
            .rows
            .clone()
            .into_iter()
            .filter(|r| matches!(r.kind.as_str(), "doc" | "knowledge" | "report"))
        {
            let id = r.id.clone();
            if let Err(e) = self.sync_one(r) {
                eprintln!("Cannot sync {id}: {e:#}");
            }
        }
        Ok(())
    }
    fn sync_one(&mut self, mut r: Row) -> Result<()> {
        validate_path(&r)?;
        let path = file(&home(), &r);
        let previous: String = self.db.query_row(
            "SELECT coalesce((SELECT digest FROM mirrors WHERE id=?),'')",
            [&r.id],
            |row| row.get(0),
        )?;
        let current = hash(r.body.as_bytes());
        if !path.try_exists()? || current != previous {
            revision(&home(), &r)?;
            atomic(&path, r.body.as_bytes())?;
            self.db.execute(
                "INSERT OR REPLACE INTO mirrors VALUES(?,?)",
                (&r.id, current),
            )?;
            return Ok(());
        }
        let body = fs::read_to_string(&path)?;
        if body != r.body {
            r.body = body;
            self.save(r, "external", "import")?;
        }
        Ok(())
    }
    pub fn backup(&self, path: &Path) -> Result<()> {
        ensure!(!path.exists(), "Destination exists");
        self.db.backup("main", path, None)?;
        Ok(())
    }
}
pub fn restore(path: &Path) -> Result<()> {
    ensure!(path.is_file(), "Missing backup");
    ensure!(
        !home().join("sdw.db").exists(),
        "Restore requires a fresh SDW_HOME to protect local changes"
    );
    let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let ok: String = db.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    ensure!(ok == "ok", "Corrupt backup");
    ensure!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))? == 1,
        "Unsupported backup format"
    );
    ensure!(
        !home().exists() || fs::read_dir(home())?.next().is_none(),
        "Restore requires an empty directory"
    );
    let dest = home();
    let stage = dest.with_file_name(format!(".sdw-restore-{}", uuid::Uuid::new_v4()));
    private_dir(&stage)?;
    let result = (|| -> Result<()> {
        db.backup("main", stage.join("sdw.db"), None)?;
        let copy = Connection::open(stage.join("sdw.db"))?;
        let mut history = copy.prepare(
            "SELECT data, seq IN (SELECT max(seq) FROM history GROUP BY id)
             FROM history ORDER BY seq",
        )?;
        let records =
            history.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, bool>(1)?)))?;
        for item in records {
            let (data, current) = item?;
            let r: Row = serde_json::from_str(&data)?;
            validate_path(&r)?;
            if !matches!(r.kind.as_str(), "doc" | "knowledge" | "report") {
                continue;
            }
            revision(&stage, &r)?;
            if current {
                let path = file(&stage, &r);
                ensure!(!path.try_exists()?, "Conflicting document paths");
                atomic(&path, r.body.as_bytes())?;
                copy.execute(
                    "INSERT OR REPLACE INTO mirrors VALUES(?,?)",
                    (&r.id, hash(r.body.as_bytes())),
                )?;
            }
        }
        drop(history);
        for item in copy
            .prepare("SELECT hash,data FROM blobs")?
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))
            })?
        {
            let (expected, bytes) = item?;
            ensure!(hash(&bytes) == expected, "Attachment checksum mismatch");
            atomic(&stage.join("attachments").join(expected), &bytes)?;
        }
        drop(copy);
        fs::rename(&stage, &dest)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(stage);
    }
    result
}
fn append(tx: &Connection, r: &mut Row, actor: &str, event: &str) -> Result<()> {
    r.time = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    r.actor = actor.into();
    r.event = event.into();
    r.version += 1;
    let data = serde_json::to_string(r)?;
    tx.execute(
        "INSERT INTO history(id,version,data) VALUES(?,?,?)",
        rusqlite::params![r.id, r.version, data],
    )?;
    tx.execute(
        "INSERT INTO search(rowid,content) VALUES(?,?)",
        (tx.last_insert_rowid(), &data),
    )?;
    Ok(())
}
