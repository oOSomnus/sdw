# 安装与本地数据

[返回首页](../README.zh-CN.md) · [English](setup.md) · **简体中文**

## 在 Linux 或 WSL 上安装

打开终端，运行 `sdw --version`。如果看到版本号，就可以直接跳到「打开 SDW」。

从源码构建需要稳定版 Rust 和 Cargo、Node.js 22.12 或更高版本和 npm，以及 C 编译器。在同时包含 `Cargo.toml` 和 `package.json` 的目录中运行以下命令。

```bash
npm ci
npm run build
cargo build --locked --release
mkdir -p "$HOME/.local/bin"
cp -i target/release/sdw "$HOME/.local/bin/sdw"
export PATH="$HOME/.local/bin:$PATH"
```

如果重开终端后找不到 `sdw`，把最后一行加到 `~/.bashrc`，再重新打开终端。

## 打开 SDW

运行 `sdw ui`，打开终端显示的完整私密链接。服务运行期间，持有链接的人可以进行审批，请勿将链接发给 Agent 或写入共享日志。重启后请使用新链接。端口被占用时可以运行 `sdw ui --port 0`。按 **Ctrl+C** 停止网页服务。

在「设置」（Settings）中分别选择界面语言和文档语言。也可以在终端运行 `sdw config set --ui zh-CN --documents zh-CN`，将两者都设为中文。

在「设置 → 外观与语言」中选择浅色、深色或跟随系统。

## 误操作后如何恢复

误点「解决」后，可以在提示消失前点击「撤销」，或在输入框外按 **Ctrl+Z**（Mac 上按 **⌘Z**）。提示消失后，仍可在已解决的批注里重新打开它。

审批、阶段和文档的变更会保留历史。可以撤回当前审批决定、回退阶段，或把旧文档恢复成新版本。新版本需要重新审批。回退阶段不会撤销已执行的部署等外部操作。

让 Agent 运行 `sdw --version`。如果它找不到命令，在能正常运行这条命令的终端里重新启动 Agent。

## 保管工作记录

数据通常保存在 `~/.local/share/sdw`。如果设置过 `SDW_HOME` 或 `XDG_DATA_HOME`，请确保 Agent 和网页服务指向同一个工作区。

运行 `sdw backup ~/sdw-backup.db` 创建包含附件的备份。需要恢复时，用 `SDW_HOME=~/sdw-restored sdw restore ~/sdw-backup.db` 将可信备份恢复到新目录。备份未加密，请妥善保管。
