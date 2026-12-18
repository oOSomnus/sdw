# Installation and local data

[Home](../README.md) · **English** · [简体中文](setup.zh-CN.md)

## Install on Linux or WSL

Open a terminal and run `sdw --version`. If you see a version number, skip to **Open SDW**.

To build from source, you need stable Rust with Cargo, Node.js 22.12 or later with npm, and a C compiler. In the folder containing `Cargo.toml` and `package.json`, run the following commands.

```bash
npm ci
npm run build
cargo build --locked --release
mkdir -p "$HOME/.local/bin"
cp -i target/release/sdw "$HOME/.local/bin/sdw"
export PATH="$HOME/.local/bin:$PATH"
```

If a new terminal can’t find `sdw`, add the last line to `~/.bashrc` and reopen the terminal.

## Open SDW

Run `sdw ui` and open the full private link it prints. Keep the link out of shared logs and agent chats. Anyone with it can act as the reviewer until the service stops. After restarting, use the new link. If the port is busy, use `sdw ui --port 0`. Press **Ctrl+C** to stop the browser service.

In **Settings** (设置), choose your interface and document languages independently. To switch both to English from the terminal, run `sdw config set --ui en --documents en`.

Choose Light, Dark or System under **Settings → Appearance & language**.

## Recover from a mistake

If you resolve a comment by accident, click **Undo** while the notice is visible or press **Ctrl+Z** (**⌘Z** on Mac) outside a text field. Later, find the comment under Resolved and reopen it.

SDW keeps a history when you withdraw a current review decision, go back a stage or restore an older document. Restoring creates a new version without carrying over approval. Going back a stage leaves external actions such as deployments in place.

Ask your agent to run `sdw --version`. If it can’t find the command, restart it from a terminal where the command works.

## Keep your records

Data normally lives in `~/.local/share/sdw`. If you use `SDW_HOME` or `XDG_DATA_HOME`, make sure the agent and browser service use the same workspace.

Run `sdw backup ~/sdw-backup.db` to create a backup with attachments. To restore a trusted backup into a new directory, run `SDW_HOME=~/sdw-restored sdw restore ~/sdw-backup.db`. Keep backups private. They are unencrypted.
