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
    let temp = path.with_extension(uuid::Uuid::new_v4().to_string());
    fs::write(&temp, data)?;
    fs::rename(temp, path)?;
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
                && r.title
                    .chars()
                    .all(|c| c.is_alphanumeric() || c == '-' || c == '_'),
            "Invalid document name"
        )
    }
    Ok(())
}
fn file(r: &Row) -> PathBuf {
    let base = if r.delivery.is_empty() {
        "knowledge".to_string()
    } else {
        format!("deliveries/{}", r.delivery)
    };
    let mut dir = home().join(base).join(&r.stream);
    if r.kind == "report" {
        dir = dir.join("reports");
    }
    dir.join(format!(
        "{}.md",
        if r.kind == "doc" { &r.title } else { &r.id }
    ))
}
impl Store {
    pub fn open() -> Result<Self> {
        let dir = home();
        fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if !dir.join("sdw.db").exists() && dir.file_name().is_some_and(|name| name == "sdw") {
                fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
            }
        }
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
    pub fn save(&mut self, mut r: Row, actor: &str, event: &str) -> Result<Row> {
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
        r.time = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        r.actor = actor.into();
        r.event = event.into();
        r.version += 1;
        let tx = self.db.transaction()?;
        let data = serde_json::to_string(&r)?;
        tx.execute(
            "INSERT INTO history(id,version,data) VALUES(?,?,?)",
            rusqlite::params![r.id, r.version, data],
        )?;
        tx.execute(
            "INSERT INTO search(rowid,content) VALUES(?,?)",
            (tx.last_insert_rowid(), &data),
        )?;
        tx.commit()?;
        self.rows.retain(|v| v.id != r.id);
        self.rows.push(r.clone());
        if matches!(r.kind.as_str(), "doc" | "knowledge" | "report") {
            self.mirror(&r)?;
        }
        Ok(r)
    }
    fn mirror(&self, r: &Row) -> Result<()> {
        validate_path(r)?;
        let b = r.body.as_bytes();
        atomic(
            &home().join(format!("revisions/{}/{}.md", r.id, r.version)),
            b,
        )?;
        atomic(&file(r), b)?;
        self.db.execute(
            "INSERT OR REPLACE INTO mirrors VALUES(?,?)",
            (&r.id, hash(b)),
        )?;
        Ok(())
    }
    fn sync(&mut self) -> Result<()> {
        for mut r in self
            .rows
            .clone()
            .into_iter()
            .filter(|r| matches!(r.kind.as_str(), "doc" | "knowledge" | "report"))
        {
            validate_path(&r)?;
            let path = file(&r);
            let previous: String = self.db.query_row(
                "SELECT coalesce((SELECT digest FROM mirrors WHERE id=?),'')",
                [&r.id],
                |row| row.get(0),
            )?;
            let current = hash(r.body.as_bytes());
            if !path.exists() || current != previous {
                self.mirror(&r)?;
                continue;
            }
            let body = fs::read_to_string(&path)?;
            if body != r.body {
                r.body = body;
                self.save(r, "external", "import")?;
            }
        }
        Ok(())
    }
    pub fn attach(&self, bytes: &[u8]) -> Result<String> {
        let h = hash(bytes);
        self.db
            .execute("INSERT OR IGNORE INTO blobs VALUES(?,?)", (&h, bytes))?;
        atomic(&home().join("attachments").join(&h), bytes)?;
        Ok(h)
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
    for result in db
        .prepare("SELECT data FROM history")?
        .query_map([], |r| r.get::<_, String>(0))?
    {
        let record: Row = serde_json::from_str(&result?)?;
        validate_path(&record)?;
    }
    for result in db
        .prepare("SELECT hash,data FROM blobs")?
        .query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))
        })?
    {
        let (expected, data) = result?;
        ensure!(hash(&data) == expected, "Attachment checksum mismatch");
    }
    ensure!(
        !home().exists() || fs::read_dir(home())?.next().is_none(),
        "Restore requires an empty directory"
    );
    fs::create_dir_all(home())?;
    db.backup("main", home().join("sdw.db"), None)?;
    let s = Store::open()?;
    for r in s
        .history()?
        .iter()
        .filter(|r| matches!(r.kind.as_str(), "doc" | "knowledge" | "report"))
    {
        s.mirror(r)?;
    }
    for item in
        s.db.prepare("SELECT data FROM blobs")?
            .query_map([], |r| r.get::<_, Vec<u8>>(0))?
    {
        s.attach(&item?)?;
    }
    Ok(())
}
