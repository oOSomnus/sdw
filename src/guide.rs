use super::*;
pub const STAGES: [&str; 6] = ["plan", "design", "build", "test", "deploy", "maintain"];
pub const DOCS: [&str; 6] = ["intent", "spec", "plan", "tests", "release", "outcome"];
pub const GUIDE: [&str; 6] = [
    "Plan · Capture intent\nAsk for the original request and capture it verbatim with sdw capture. Identify affected people and systems, pain, baseline, constraints and unanswered questions. Separate observations from assumptions. Ask for measurable success criteria and how to verify them. Never invent targets. Record each with sdw metric add. Suggest quick for small fixes, extended for dependent projects, standard otherwise.\nintent.md: Problem / Users / Outcome and measurement / Constraints / Open questions",
    "Design · Requirements and solution\nRead intent and project knowledge. In one design conversation compare alternatives, tradeoffs, contracts, dependencies and acceptance tests. Record rejected alternatives and the rationale with sdw decision add. Ask for human judgment on scope and architecture. Use sdw stream add for parallel tracks.\nspec.md: Scope / Alternatives / Interfaces / Acceptance examples / Risks",
    "Build · Plan before editing\nRead approved requirements and repository conventions. Map affected files, ordered changes, risks, tests and proof. Request review of plan before implementation. After approval make small verifiable changes. Use existing build checks and isolated worktrees for concurrent work. Record actual changes, deviations, commits and reusable knowledge. Never assume permission for risky actions.\nplan.md: Files / Order / Dependencies / Risk / Proof. Record implementation via sdw activity add.",
    "Test · Close the feedback loop\nRun deterministic checks against acceptance criteria, reproduce failures, fix and repeat. Include edge cases, regression tests and continuous evals where applicable. Link commands, environment, commit and actual outputs. Report skipped checks and residual risk. Never claim unobserved results.\ntests.md: Criteria / Checks / Results / Gaps",
    "Deploy · Reviewed release\nCheck diff, PR findings, external CI, permissions, rollout and rollback triggers. Escalate high-risk changes to the human. Request approval before release. SDW never deploys. Record the actual version, environment and observed deployment proof via sdw activity add before advancing.\nrelease.md: PR / Checks / Rollout / Rollback / Owner",
    "Maintain · Measure outcomes\nCompare production evidence with original targets over the agreed window. If inaccessible, request evidence via sdw inbox add. Preserve supplied files and provenance. Record each observation via sdw metric record. Investigate regressions and create linked captures for follow-up. Document why any result remains unverified.\noutcome.md: Target vs actual / Evidence / Lessons / Follow-up",
];
pub fn index(stage: &str) -> Result<usize> {
    STAGES
        .iter()
        .position(|s| *s == stage)
        .context("Expected plan, design, build, test, deploy or maintain")
}
pub fn guide(stage: &str) -> Result<String> {
    if stage.is_empty() {
        return Ok(format!(
            "{}\n\nRun sdw guide <stage>. Always preserve source material, decisions and unresolved questions.\nSource: https://claude.com/resources/articles/the-ai-native-sdlc-playbook",
            GUIDE.join("\n\n")
        ));
    }
    Ok(GUIDE[index(stage)?].into())
}
#[derive(Serialize)]
pub struct Step {
    kind: String,
    target: String,
    message: String,
}
pub fn required(s: &Store, d: &Row, w: &str) -> Vec<String> {
    steps(s, d, w).into_iter().map(|v| v.message).collect()
}
pub fn gated(s: &Store, d: &Row) -> bool {
    let gates =
        s.rows
            .iter()
            .find(|r| r.kind == "config")
            .map_or("plan design build deploy", |r| {
                r.meta
                    .get("gates")
                    .map_or("plan design build deploy", String::as_str)
            });
    gates.split_whitespace().any(|st| st == d.stage)
        && (d.stage == "deploy" || !s.find(&d.delivery).is_ok_and(|r| r.get("mode") == "quick"))
}
pub fn steps(s: &Store, d: &Row, w: &str) -> Vec<Step> {
    let n = index(&d.stage).unwrap();
    let mut tasks: Vec<Step> = vec![];
    let mut add = |kind: &str, target: &str, message: String| {
        if kind == "review" && tasks.iter().any(|t| t.kind == kind && t.target == target) {
            return;
        }
        tasks.push(Step {
            kind: kind.into(),
            target: target.into(),
            message,
        })
    };
    let rows: Vec<_> = s
        .rows
        .iter()
        .filter(|r| {
            r.delivery == d.delivery && (w.is_empty() || r.stream.is_empty() || r.stream == w)
        })
        .collect();
    let doc = rows
        .iter()
        .find(|r| r.kind == "doc" && r.stream == w && r.title == DOCS[n]);
    let quick = s.find(&d.delivery).is_ok_and(|r| r.get("mode") == "quick");
    if d.status == "closed" {
        for r in &rows {
            if r.kind == "review" && r.status == "pending" {
                add(
                    "pending",
                    &r.id,
                    format!(
                        "Recheck withdrawn review {} before relying on closed work",
                        r.id
                    ),
                );
            }
        }
        return tasks;
    }
    if let Some(a) = doc {
        if !rows.iter().any(|r| {
            r.kind == "review"
                && r.parent == a.id
                && r.revision == a.version
                && r.status == "pending"
        }) && gated(s, d)
            && !rows.iter().any(|r| {
                r.kind == "review"
                    && r.parent == a.id
                    && r.revision == a.version
                    && r.status == "approved"
            })
        {
            add(
                "review",
                &a.id,
                format!(
                    "Obtain human approval: sdw review request {} --base {}",
                    a.id, a.version
                ),
            )
        }
    } else {
        add(
            "write",
            DOCS[n],
            format!(
                "Write {}.md: sdw doc write {} --file FILE",
                DOCS[n], DOCS[n]
            ),
        )
    }
    if n == 0 && !quick && !rows.iter().any(|r| r.kind == "metric") {
        add("metric", "", "Define success: sdw metric add --help".into())
    }
    for r in &rows {
        if r.kind == "doc"
            && doc.is_none_or(|a| a.id != r.id)
            && rows.iter().any(|v| {
                v.kind == "review"
                    && v.parent == r.id
                    && v.status == "approved"
                    && v.revision < r.version
            })
            && !rows.iter().any(|v| {
                v.kind == "review"
                    && v.parent == r.id
                    && v.revision == r.version
                    && matches!(v.status.as_str(), "approved" | "pending")
            })
        {
            add(
                "review",
                &r.id,
                format!(
                    "Changed since approval: sdw review request {} --base {}",
                    r.id, r.version
                ),
            );
        }
        if matches!(r.kind.as_str(), "comment" | "inbox" | "review")
            && matches!(
                r.status.as_str(),
                "open" | "pending" | "changes" | "rejected"
            )
        {
            if r.kind == "review"
                && let Ok(a) = s.find(&r.parent)
                && a.version != r.revision
            {
                add(
                    "review",
                    &a.id,
                    format!(
                        "Replace stale review {}: sdw review request {} --base {}",
                        r.id, a.id, a.version
                    ),
                );
                continue;
            }
            if r.status == "pending" && s.find(&r.parent).is_ok_and(|a| a.version == r.revision) {
                add(
                    "pending",
                    &r.id,
                    format!("Wait for human review {} in sdw ui", r.id),
                );
                continue;
            }
            add(
                "attention",
                &r.id,
                format!("Resolve {} {}: {} {}", r.kind, r.id, r.title, r.body),
            )
        }
        if n == 5 && w.is_empty() && r.kind == "metric" && r.status == "open" {
            add(
                "measure",
                &r.id,
                format!("Measure {}: sdw metric record {} --help", r.title, r.id),
            )
        }
        if w.is_empty()
            && r.kind == "stream"
            && n >= 2
            && index(&r.stage).unwrap() <= n
            && r.status != "closed"
        {
            add(
                "stream",
                &r.id,
                format!("Advance workstream {} ({})", r.id, r.stage),
            )
        }
    }
    if !w.is_empty() {
        if let Ok(parent) = s.find(&d.delivery)
            && index(&parent.stage).unwrap() < 2
        {
            add(
                "parent",
                &d.delivery,
                format!(
                    "Complete shared planning and design: sdw next --delivery {}",
                    d.delivery
                ),
            );
        }
        for dep in d.get("depends").split(',').filter(|v| !v.is_empty()) {
            if let Ok(p) = s.find(dep)
                && index(&p.stage).unwrap() <= n
                && p.status != "closed"
            {
                add("dependency", dep, format!("Waiting for {dep}"))
            }
        }
    }
    if matches!(n, 2 | 4)
        && !rows
            .iter()
            .any(|r| r.kind == "activity" && r.stage == d.stage && r.stream == w)
        && !rows.iter().any(|r| r.kind == "stream" && w.is_empty())
    {
        add(
            "activity",
            "",
            "Record actual changes or release proof: sdw activity add TEXT".into(),
        )
    }
    tasks
}
pub fn next(s: &Store, d: &Row, w: &str) -> Result<Value> {
    let config = s.rows.iter().find(|r| r.kind == "config");
    let language = if config.is_some_and(|c| c.get("documents") == "en") {
        "English"
    } else {
        "Simplified Chinese"
    };
    let actions = steps(s, d, w);
    let tasks: Vec<_> = actions.iter().map(|v| &v.message).collect();
    let mut rules: Vec<_> = s
        .rows
        .iter()
        .filter(|r| {
            r.kind == "config"
                || r.id == d.delivery
                || r.id == w
                || r.kind == "project"
                    && s.rows
                        .iter()
                        .any(|a| a.delivery == d.delivery && a.project == r.id)
        })
        .filter(|r| !r.get("prompt").is_empty())
        .collect();
    rules.sort_by_key(|r| match r.kind.as_str() {
        "config" => 0,
        "project" => 1,
        "delivery" => 2,
        _ => 3,
    });
    let mut rules: Vec<_> = rules.iter().map(|r| r.get("prompt")).collect();
    if let Some(c) = config
        && !c.get(&d.stage).is_empty()
    {
        rules.push(c.get(&d.stage));
    }
    Ok(
        json!({"playbook":"sdw-1","delivery":d.delivery,"stream":w,"stage":d.stage,"status":d.status,"instructions":guide(&d.stage)?,"rules":rules,"language":format!("Write all SDW documents, decisions and reports in {language}. Preserve quotations, code and identifiers."),"read":"sdw status | sdw doc list | sdw knowledge list | sdw review list","actions":actions,"outstanding":tasks,"next":if d.status=="closed"&&tasks.is_empty(){"Closed. See sdw activity list"}else if tasks.is_empty(){if d.stage=="maintain"{"sdw stage close --help"}else{"sdw stage advance"}}else{"Address outstanding items. Ask the human for missing facts."}}),
    )
}
