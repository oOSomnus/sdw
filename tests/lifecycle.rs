use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
};
struct Test(PathBuf);
impl Test {
    fn new() -> Self {
        Self(std::env::temp_dir().join(uuid::Uuid::new_v4().to_string()))
    }
    fn cmd(&self) -> Command {
        let mut c = Command::new(env!("CARGO_BIN_EXE_sdw"));
        c.env("SDW_HOME", &self.0).arg("--json");
        c
    }
    fn run(&self, args: &[&str]) -> Value {
        let out = self.cmd().args(args).output().unwrap();
        assert!(
            out.status.success(),
            "{args:?} {}",
            String::from_utf8_lossy(&out.stderr)
        );
        if matches!(args[0], "backup" | "restore") {
            assert!(out.stdout.is_empty());
            return Value::Null;
        }
        let value: Value = serde_json::from_slice(&out.stdout).expect("SDW must return valid JSON");
        if args[0] == "snapshot" {
            for key in ["rows", "events", "guide"] {
                assert!(value[key].is_array());
            }
            assert!(value["actions"].is_object());
        }
        value
    }
    fn fails(&self, args: &[&str]) {
        assert!(
            !self.cmd().args(args).output().unwrap().status.success(),
            "{args:?}"
        )
    }
}
impl Drop for Test {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
#[test]
fn lifecycle() {
    let s = Test::new();
    s.run(&["capture", "login latency"]);
    s.run(&["capture", "convert", "Q-001"]);
    s.run(&[
        "config",
        "set",
        "--documents",
        "en",
        "--gates",
        "",
        "--prompt",
        "Keep sources",
    ]);
    assert!(
        s.run(&["next"])["language"]
            .as_str()
            .unwrap()
            .contains("English")
    );
    s.run(&["doc", "write", "intent", "--body", "800 to 300"]);
    s.fails(&["stage", "advance"]);
    s.run(&[
        "metric",
        "add",
        "P95",
        "--baseline",
        "800",
        "--target",
        "300",
    ]);
    for name in ["spec", "plan", "tests", "release", "outcome"] {
        s.run(&["stage", "advance"]);
        s.run(&["doc", "write", name, "--body", name]);
        if name == "plan" || name == "release" {
            s.fails(&["stage", "advance"]);
            s.run(&["activity", "add", "verified", "--commit", "a3f2"]);
        }
    }
    s.fails(&["stage", "close", "met"]);
    s.run(&["inbox", "add", "production data", "--type", "evidence"]);
    let file = s.0.join("metrics.csv");
    fs::write(&file, "p95,306").unwrap();
    s.run(&[
        "evidence",
        "add",
        "Production",
        "--file",
        file.to_str().unwrap(),
    ]);
    s.run(&[
        "metric", "record", "M-001", "--actual", "306", "--source", "E-001", "--result", "missed",
    ]);
    s.fails(&["stage", "close", "missed", "--reason", "slow"]);
    s.run(&["inbox", "done", "I-001"]);
    s.fails(&["stage", "close", "met"]);
    s.run(&["stage", "close", "missed", "--reason", "slow"]);
    assert_eq!(s.run(&["delivery", "show", "D-001"])["status"], "closed");
    let backup = s.0.join("backup.db");
    s.run(&["backup", backup.to_str().unwrap()]);
    let other = Test::new();
    other.run(&["restore", backup.to_str().unwrap()]);
    assert_eq!(s.run(&["snapshot"]), other.run(&["snapshot"]));
    assert_eq!(
        fs::read_to_string(other.0.join("deliveries/D-001/intent.md")).unwrap(),
        "800 to 300"
    );
    assert_eq!(
        fs::read_dir(other.0.join("attachments")).unwrap().count(),
        1
    );
    s.fails(&["restore", backup.to_str().unwrap()]);
}
#[test]
fn revisions() {
    let s = Test::new();
    s.run(&["start", "Test"]);
    s.run(&["doc", "write", "intent", "--body", "original"]);
    let edit = |body: &str| {
        s.cmd()
            .args(["doc", "write", "intent", "--body", body, "--base", "1"])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .unwrap()
    };
    let mut a = edit("A");
    let mut b = edit("B");
    assert_ne!(a.wait().unwrap().success(), b.wait().unwrap().success());
    fs::write(s.0.join("deliveries/D-001/intent.md"), "外部编辑").unwrap();
    assert_eq!(s.run(&["doc", "read", "intent"])["version"], 3);
    assert_eq!(s.run(&["search", "编辑"])[0]["id"], "A-001");
    s.fails(&["doc", "write", "../escape", "--body", "bad"]);
    s.fails(&["review", "request", "A-001", "--base", "1"]);
    s.run(&["review", "request", "A-001", "--base", "3"]);
    s.fails(&["stage", "advance"]);
    s.run(&["start", "Another"]);
    s.fails(&["doc", "write", "intent", "--body", "ambiguous"]);
}
fn git(dir: &Path, args: &[&str]) -> String {
    let o = Command::new("git")
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    String::from_utf8(o.stdout).unwrap()
}
#[test]
fn worktrees() {
    let s = Test::new();
    let root = s.0.join("repo ");
    fs::create_dir_all(&root).unwrap();
    git(&root, &["init", "-b", "main"]);
    git(
        &root,
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.invalid",
            "commit",
            "--allow-empty",
            "-m",
            "init",
        ],
    );
    git(&root, &["worktree", "add", "../second", "-b", "feature"]);
    let other = s.0.join("second");
    let at = |dir: &Path, args: &[&str]| {
        let o = s.cmd().current_dir(dir).args(args).output().unwrap();
        assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
        serde_json::from_slice::<Value>(&o.stdout).unwrap()
    };
    at(&root, &["project", "add", "web"]);
    assert_eq!(
        at(&root, &["project", "worktrees", "P-001"])[0]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        at(&other, &["start", "main work", "--mode", "extended"])["project"],
        "P-001"
    );
    at(
        &root,
        &[
            "stream",
            "add",
            "server",
            "--project",
            "P-001",
            "--delivery",
            "D-001",
        ],
    );
    at(
        &other,
        &[
            "stream",
            "add",
            "front",
            "--project",
            "P-001",
            "--delivery",
            "D-001",
            "--depends",
            "W-001",
        ],
    );
    assert_eq!(at(&root, &["next"])["stream"], "W-001");
    assert_eq!(at(&other, &["next"])["stream"], "W-002");
    assert!(
        at(&other, &["next"])
            .to_string()
            .contains("Waiting for W-001")
    );
    assert_eq!(
        at(&root, &["project", "show", "P-001"])["meta"]["root"],
        root.to_str().unwrap()
    );
    for w in ["W-001", "W-002"] {
        s.run(&["doc", "write", "notes", "--stream", w, "--body", w]);
    }
    for group in ["doc", "activity"] {
        let records = s.run(&[group, "list", "--stream", "W-001"]);
        let items = records.as_array().unwrap();
        assert!(items.iter().any(|r| r["stream"] == "W-001"));
        assert!(
            items
                .iter()
                .all(|r| r["stream"] == "W-001" || r["id"] == "W-001")
        );
    }
    for dir in [&root, &other] {
        assert_eq!(git(dir, &["status", "--porcelain"]), "");
    }
}

#[test]
fn recovery_is_versioned() {
    let s = Test::new();
    s.run(&["start", "Demo"]);
    s.run(&["inbox", "add", "Question"]);
    s.run(&["inbox", "done", "I-001"]);
    s.fails(&["undo", "I-001", "--base", "1"]);
    assert_eq!(s.run(&["undo", "I-001", "--base", "2"])["status"], "open");
    s.run(&["inbox", "snooze", "I-001", "--until", "2030-06-01"]);
    assert!(s.run(&["inbox", "unsnooze", "I-001"])["meta"]["until"].is_null());
    s.run(&["inbox", "done", "I-001"]);
    assert_eq!(s.run(&["inbox", "reopen", "I-001"])["status"], "open");
    s.run(&["config", "set", "--theme", "dark"]);
    s.fails(&["config", "set", "--theme", "xx"]);
    s.run(&["doc", "write", "intent", "--body", "one"]);
    s.run(&["doc", "write", "intent", "--body", "two", "--base", "1"]);
    let v = s.run(&[
        "doc",
        "restore",
        "A-001",
        "--revision",
        "1",
        "--base",
        "2",
        "--reason",
        "typo",
    ]);
    assert_eq!(v["body"], "one");
    assert_eq!(v["version"], 3);
    s.fails(&["undo", "A-001", "--base", "3"]);
    assert_eq!(s.run(&["doc", "history", "intent"])[1]["body"], "two");
}

#[test]
fn review_replacement_is_atomic() {
    let s = Test::new();
    s.run(&["start", "Review"]);
    s.fails(&["stage", "skip", "--reason", "no review yet"]);
    s.run(&["doc", "write", "intent", "--body", "A"]);
    s.run(&["review", "request", "A-001", "--base", "1"]);
    s.run(&["doc", "write", "intent", "--base", "1", "--body", "B"]);
    let guide = s.run(&["next"]).to_string();
    assert!(guide.contains("sdw review request A-001 --base 2"));
    assert!(!guide.contains("Resolve review R-001"));
    s.fails(&[
        "review",
        "request",
        "A-001",
        "--base",
        "2",
        "--project",
        "P-999",
    ]);
    assert_eq!(s.run(&["review", "show", "R-001"])["status"], "pending");
    s.run(&["review", "request", "A-001", "--base", "2"]);
    assert_eq!(s.run(&["review", "show", "R-001"])["status"], "superseded");
}

#[test]
fn mirror_and_attachment_failures_are_isolated() {
    let s = Test::new();
    s.run(&["start", "Mirror"]);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&s.0).unwrap().permissions().mode() & 0o077, 0);
    }
    s.run(&["doc", "write", "Plan", "--body", "original"]);
    s.fails(&["doc", "write", "plan", "--body", "collision"]);
    s.fails(&["doc", "write", &"a".repeat(253), "--body", "long"]);
    assert_eq!(s.run(&["doc", "list"]).as_array().unwrap().len(), 1);
    let path = s.0.join("deliveries/D-001/Plan.md");
    fs::write(&path, [255]).unwrap();
    assert_eq!(s.run(&["doc", "read", "Plan"])["body"], "original");
    s.fails(&["doc", "write", "Plan", "--body", "overwrite", "--base", "1"]);
    assert_eq!(fs::read(&path).unwrap(), [255]);
    fs::write(&path, "fixed").unwrap();
    let before = fs::metadata(&path).unwrap().modified().unwrap();
    assert_eq!(s.run(&["doc", "read", "Plan"])["version"], 2);
    assert_eq!(fs::metadata(&path).unwrap().modified().unwrap(), before);
    s.fails(&[
        "evidence",
        "add",
        "Proof",
        "--delivery",
        "D-999",
        "--file",
        path.to_str().unwrap(),
    ]);
    assert!(!s.0.join("attachments").exists());
    let db = rusqlite::Connection::open(s.0.join("sdw.db")).unwrap();
    assert_eq!(
        db.query_row("SELECT count(*) FROM blobs", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn failed_restore_can_retry_without_importing_history() {
    let original = Test::new();
    original.run(&["start", "Restore"]);
    original.run(&["doc", "write", "intent", "--body", "older"]);
    original.run(&["doc", "write", "intent", "--body", "newer", "--base", "1"]);
    let backup = original.0.join("good.db");
    original.run(&["backup", backup.to_str().unwrap()]);
    let broken = original.0.join("broken.db");
    fs::copy(&backup, &broken).unwrap();
    rusqlite::Connection::open(&broken)
        .unwrap()
        .execute("INSERT INTO blobs VALUES('invalid',x'01')", [])
        .unwrap();
    let dest = Test::new();
    fs::create_dir(&dest.0).unwrap();
    dest.fails(&["restore", broken.to_str().unwrap()]);
    assert!(fs::read_dir(&dest.0).unwrap().next().is_none());
    dest.run(&["restore", backup.to_str().unwrap()]);
    assert_eq!(
        fs::read_to_string(dest.0.join("deliveries/D-001/intent.md")).unwrap(),
        "newer"
    );
    assert_eq!(
        fs::read_to_string(dest.0.join("revisions/A-001/1.md")).unwrap(),
        "older"
    );
    assert_eq!(dest.run(&["snapshot"]), original.run(&["snapshot"]));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&dest.0).unwrap().permissions().mode() & 0o077,
            0
        );
    }
}
