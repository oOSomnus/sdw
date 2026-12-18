# SDW · Software Delivery Workspace

**English** · [简体中文](README.zh-CN.md)

SDW gives you and your coding agent a shared record of a software change. You review the work in a browser. Your agent uses the `sdw` command to save decisions, read feedback and pick up where the last conversation ended.

A **delivery** is one change you want to make. It keeps the original goal, the plan you approved and the results you measured together, even when the work spans several projects.

## Work through a change with your agent

[Install SDW](docs/setup.md), then run `sdw ui` and open the address it prints. Your agent needs access to the same local `sdw` command. No extra skill or plugin is required.

### 1. Agree on the goal

> People say sign-in is slow. Run `sdw` to learn how to start a delivery. Ask me what we should measure before proposing a fix.

Tell the agent what you know. For example, sign-in takes eight seconds on average and you want it down to three. Ask it to record that target. Open **Deliveries** to check that you agree on what success means.

### 2. Review the plan

Ask the agent to compare options, record why it prefers one and send the plan for review. In **Inbox**, select a passage and leave a comment such as “How will this work on older phones?”

The agent can read your comment and revise the plan. Compare versions and approve the one you want it to follow.

### 3. Check the result

After release, give the agent the measurements you have. Ask it to compare them with the original target and save the evidence. If the numbers are missing, leave the delivery open for verification.

## Continue in a new conversation

> Find the sign-in delivery in SDW. Tell me what we approved, what changed and what still needs my attention.

SDW runs locally. It only knows what you or your agent record. When a conversation changes the plan, ask the agent to save the decision and its reason.

[More ways to work with your agent](docs/playbook.md) · [Installation and local data](docs/setup.md)
