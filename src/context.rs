use super::*;
use actions::Params;
fn git(dir: &Path, args: &[&str]) -> Option<String> {
    let o = std::process::Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .ok()?;
    o.status.success().then(|| {
        String::from_utf8_lossy(&o.stdout)
            .trim_end_matches('\n')
            .to_string()
    })
}
pub fn repo(dir: &Path) -> (String, String, String) {
    let root = git(dir, &["rev-parse", "--show-toplevel"]).unwrap_or_default();
    let common = git(
        dir,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )
    .unwrap_or_default();
    let branch = git(dir, &["branch", "--show-current"]).unwrap_or_default();
    (root, common, branch)
}
pub fn worktrees(dir: &Path) -> Vec<BTreeMap<String, String>> {
    git(dir, &["worktree", "list", "--porcelain"])
        .unwrap_or_default()
        .split("\n\n")
        .filter(|entry| !entry.is_empty())
        .map(|entry| {
            entry
                .lines()
                .map(|line| {
                    let (k, v) = line.split_once(' ').unwrap_or((line, ""));
                    (k.to_string(), v.to_string())
                })
                .collect()
        })
        .collect()
}
pub fn resolve(s: &Store, a: &Args) -> Result<(String, String)> {
    let explicit = Params::get(a, "delivery");
    if !Params::get(a, "stream").is_empty() {
        let w = s.find(Params::get(a, "stream"))?;
        ensure!(
            w.kind == "stream" && (explicit.is_empty() || w.delivery == explicit),
            "Invalid workstream"
        );
        return Ok((w.delivery.clone(), w.id.clone()));
    }
    if !explicit.is_empty() {
        ensure!(s.find(explicit)?.kind == "delivery", "Invalid delivery");
        return Ok((explicit.into(), String::new()));
    }
    let (root, common, branch) = repo(Path::new("."));
    let cwd = env::current_dir()?;
    let mut candidates = vec![];
    for r in &s.rows {
        if !matches!(r.kind.as_str(), "delivery" | "stream") || r.status == "closed" {
            continue;
        }
        let score = if !Params::get(a, "project").is_empty() {
            if Params::get(a, "project") != r.project {
                continue;
            }
            5
        } else if !root.is_empty() && r.get("root") == root && r.get("branch") == branch {
            4
        } else if !common.is_empty()
            && r.get("repo") == common
            && r.get("branch") == branch
            && !branch.is_empty()
        {
            3
        } else if (!common.is_empty() && r.get("repo") == common)
            || (!r.get("root").is_empty()
                && r.get("repo").is_empty()
                && cwd.starts_with(r.get("root")))
            || s.find(&r.project)
                .is_ok_and(|p| project_match(p, &common, &cwd))
        {
            2
        } else if r.kind == "delivery" && (common.is_empty() || r.get("repo").is_empty()) {
            1
        } else {
            continue;
        };
        candidates.push((score, r))
    }
    let max = candidates.iter().map(|v| v.0).max().unwrap_or(0);
    candidates.retain(|v| v.0 == max);
    if candidates.iter().any(|(_, r)| r.kind == "stream") {
        let parents: Vec<_> = candidates
            .iter()
            .filter(|(_, r)| r.kind == "stream")
            .map(|(_, r)| r.delivery.clone())
            .collect();
        candidates.retain(|(_, r)| r.kind == "stream" || !parents.contains(&r.id))
    }
    ensure!(
        candidates.len() <= 1,
        "Ambiguous context. Use --delivery or --stream: {}",
        candidates
            .iter()
            .map(|(_, r)| format!("{} {}", r.id, r.title))
            .collect::<Vec<_>>()
            .join(", ")
    );
    Ok(candidates
        .first()
        .map(|(_, r)| {
            (
                r.delivery.clone(),
                if r.kind == "stream" {
                    r.id.clone()
                } else {
                    String::new()
                },
            )
        })
        .unwrap_or_default())
}

fn local_path(raw: &str) -> Result<PathBuf> {
    let path = if raw == "~" || raw.starts_with("~/") {
        let mut p = PathBuf::from(env::var_os("HOME").context("Missing HOME")?);
        if raw.len() > 2 {
            p.push(&raw[2..])
        }
        p
    } else {
        PathBuf::from(raw)
    };
    path.canonicalize()
        .context("Path not found or inaccessible")
}

// Only directory entries are returned. File contents never pass through this picker.
pub fn browse(raw: &str) -> Result<Value> {
    let path = local_path(if raw.is_empty() { "~" } else { raw })?;
    let mut entries = vec![];
    for item in fs::read_dir(&path)?.flatten() {
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        let p = item.path();
        if p.is_dir() || p.is_file() {
            entries.push(json!({"name":name,"path":p,"folder":p.is_dir()}))
        }
    }
    Ok(json!({"path":path,"parent":path.parent(),"entries":entries}))
}

pub fn bind(r: &mut Row, path: &str, branch: &str) -> Result<()> {
    let explicit = !path.is_empty();
    let p = local_path(if explicit { path } else { "." })?;
    let raw = p.to_str().context("Path needs valid UTF-8")?;
    if p.is_file() {
        r.set(&format!("file-{raw}"), raw);
        return Ok(());
    }
    ensure!(p.is_dir(), "Choose a file or directory");
    let (mut root, common, head) = repo(&p);
    if common.is_empty() {
        if !explicit {
            return Ok(());
        }
        root = raw.into();
        if r.kind == "project" {
            r.set(&format!("dir-{raw}"), raw)
        }
    } else if r.kind == "project" {
        r.set(&format!("repo-{common}"), &root)
    }
    r.set("root", root);
    r.set("repo", common);
    r.set("branch", if branch.is_empty() { &head } else { branch });
    Ok(())
}
pub fn unbind(r: &mut Row, path: &str) -> Result<()> {
    let active = r.get("root") == path;
    let count = r.meta.len();
    r.meta.retain(|k, v| {
        !(v == path
            && ["file-", "repo-", "dir-"]
                .iter()
                .any(|prefix| k.starts_with(prefix)))
    });
    ensure!(active || count != r.meta.len(), "Unknown binding");
    if active {
        for k in ["root", "repo", "branch"] {
            r.meta.remove(k);
        }
    }
    Ok(())
}
pub fn project_match(p: &Row, common: &str, dir: &Path) -> bool {
    (!common.is_empty() && p.meta.contains_key(&format!("repo-{common}")))
        || p.meta
            .iter()
            .any(|(k, v)| k.starts_with("dir-") && dir.starts_with(v))
}
