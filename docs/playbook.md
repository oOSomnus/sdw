# Working with your agent on faster sign-in

[Home](../README.md) · **English** · [简体中文](playbook.zh-CN.md)

These conversations follow one change from the first complaint to the weekly report. Use your own words. When you start with a new agent, ask it to run `sdw` to learn how to read and update the records.

Expand **Commands the agent runs** to see the SDW calls behind each exchange. These examples omit intervening development and stage transitions. IDs, paths and versions vary by workspace.

## From an idea to a goal

### Save an idea · Captures

> **You**: Another customer just said mobile sign-in feels slow. Save that for later. Let’s stay focused on payments today.
>
> **Agent**: I saved “Slow mobile sign-in” in Captures with the customer’s feedback. The payments plan is unchanged.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw
sdw capture "Slow mobile sign-in" --body "Another customer reported a long wait on a phone."
```

</details>

### Start a delivery · Deliveries and metrics

> **You**: Let’s work on that sign-in problem we saved.
>
> **Agent**: I turned the capture into a delivery. What should we measure?
>
> **You**: Signing in on a phone takes eight seconds on average. I’d like an average of three seconds or less over the first week after release.
>
> **Agent**: I recorded the baseline, target and measurement window under Plan and added a metric for average mobile sign-in time.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw capture list
sdw capture convert Q-001
sdw doc write intent --delivery D-001 --body "Reduce average mobile sign-in time from 8s to 3s or less in the first week after release."
sdw metric add "Average mobile sign-in time" --delivery D-001 \
  --baseline 8 --target "<=3" --unit seconds --window 7d
```

</details>

### Connect code and reference material · Projects

> **You**: The server code is in `~/work/auth`. Link it to the API notes in `~/notes/login.md`.
>
> **Agent**: I linked both paths to the authentication project. The file stays where it is. You can see both links under Project & files.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw project add Auth --path ~/work/auth
sdw project bind P-001 --path ~/notes/login.md
sdw delivery bind D-001 --project P-001
```

</details>

## Decide how to build it

### Keep the reasoning · Decisions

> **You**: Why combine requests before trying a cache?
>
> **Agent**: Combining requests saves a network round trip. A cache would also need to handle expired sessions.
>
> **You**: Let’s combine the requests. Save the reasoning so we don’t have to repeat this discussion.
>
> **Agent**: I recorded your choice, the tradeoff and why we deferred caching in the delivery’s decisions.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw decision add "Combine sign-in requests" --delivery D-001 \
  --alternatives "Cache session data" \
  --reason "Save one round trip without having to invalidate expired sessions."
```

</details>

### Coordinate two projects · Workstreams

> **You**: I’ll open separate agent sessions for the server and the mobile app. How will they know what needs to happen first?
>
> **Agent**: I created two workstreams in the same delivery. The mobile workstream depends on the new server endpoint. Each session can see its own progress and read the shared API design.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw project add Mobile --path ~/work/mobile
sdw stream add Auth --project P-001 --delivery D-001 --path ~/work/auth
sdw stream add Mobile --project P-002 --delivery D-001 --path ~/work/mobile --depends W-001
sdw doc write spec --delivery D-001 --file ~/notes/login.md
sdw next --stream W-002
```

</details>

### Choose when to pause · Settings

> **You**: For this standard delivery, I want to see the implementation plan before coding and the release plan before rollout.
>
> **Agent**: Select Build and Deploy under Settings → Workflow → Approval stages, then click **Save**. I’ll submit each document and wait for your approval before acting.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw config show
sdw doc write plan --delivery D-001 --body "Combine sign-in requests and remove the old endpoint."
sdw review request A-003 --base 1
```

</details>

### Comment on the plan · Inbox

> **You**: I highlighted “remove the old endpoint” in the plan and asked what happens to older app versions.
>
> **Agent**: I checked. Older versions still use it. Version 2 keeps the endpoint until those versions are retired. I replied to your comment and submitted the revision for review.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw review list --delivery D-001
sdw doc read plan --delivery D-001
sdw doc write plan --delivery D-001 --base 1 \
  --body "Combine sign-in requests. Keep the old endpoint until older app versions are retired."
sdw review reply C-001 --body "Version 2 keeps the old endpoint for older apps."
sdw review request A-003 --base 2
```

</details>

Once the reply addresses your concern, resolve the comment in the browser. Open version 2 in **Inbox** and click **Diff** to see what changed. Click **Approve** when you’re satisfied. That approval applies only to version 2.

### Resume in a new conversation · Delivery overview

> **You**: Pick up the mobile sign-in work. What did we agree on last time?
>
> **Agent**: You approved version 2, which keeps the old endpoint. The server work is done. The mobile app still needs a compatibility test for older versions. I’ll start there.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw delivery list
sdw status --delivery D-001
sdw doc read plan --delivery D-001
sdw next --stream W-002
```

</details>

## Check what happened after release

### Find out what shipped · Timeline

> **You**: What actually went live on Wednesday?
>
> **Agent**: Only the server change shipped on Wednesday. The mobile app passed compatibility testing and shipped on Friday. Friday is the start of the measurement window for the full change.

<details>
<summary>Commands the agent runs</summary>

```bash
# Each session records its results after the test or release
sdw activity add "Server shipped Wednesday" --stream W-001 --type release
sdw activity add "Compatibility test passed" --stream W-002 --type test
sdw activity add "Mobile shipped Friday" --stream W-002 --type release

# Look up the timeline to answer your question
sdw activity list --delivery D-001 --type release
sdw activity list --delivery D-001 --type test
```

</details>

### Supply production data · Inbox and evidence

> **You**: It’s been a week. Did we meet the target?
>
> **Agent**: I can’t access production monitoring. I requested seven days of mobile sign-in data in Inbox and left the metric open.
>
> **You**: Here’s the export, `login.csv`. Each row is the duration of one mobile sign-in.
>
> **Agent**: The seven-day average was 2.7 seconds, within the three-second target. I saved the original file as evidence and linked the result to the metric.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw inbox add "Please send seven days of mobile sign-in times" --type evidence --delivery D-001

# After receiving the file and calculating the average
sdw evidence add "First week after mobile release" --delivery D-001 --file ./login.csv
sdw metric record M-001 --actual 2.7 --source E-001 --result met
sdw inbox done I-001
```

</details>

### Share the result · Reports

> **You**: Give me two sentences for the weekly update and include the source.
>
> **Agent**: Average mobile sign-in time fell from eight seconds to 2.7 seconds, meeting our target. The measurement covers the first seven days after the mobile release. I saved this in Reports with references to the release record and the evidence ID for `login.csv`.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw metric show M-001
sdw activity list --delivery D-001 --type release
sdw report add "Weekly update: mobile sign-in" --delivery D-001 --parent M-001 --source LOG-003 \
  --body "Average sign-in time fell from 8s to 2.7s, meeting the target. The data covers seven days after Friday’s mobile release (release LOG-003, evidence E-001, login.csv)."
```

</details>

### Keep a lesson for next time · Knowledge

> **You**: Whenever we change the sign-in API, we should check older app versions.
>
> **Agent**: I saved that convention in Knowledge with this delivery as an example. Next time, ask the agent to consult it before designing the API.

<details>
<summary>Commands the agent runs</summary>

```bash
sdw knowledge add "Sign-in API compatibility" --parent D-001 \
  --body "Before removing an endpoint, check which app versions still call it."
```

</details>

The delivery stages follow the [AI-native SDLC Playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook). SDW keeps what you and your agents record. You decide when to start each session.
