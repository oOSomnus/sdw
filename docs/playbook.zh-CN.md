# 和 Agent 一起做一次登录优化

[返回首页](../README.zh-CN.md) · [English](playbook.md) · **简体中文**

下面用同一个需求演示常见的协作场景。你可以用自己的话提要求。换了新 Agent，先让它运行 `sdw`，了解怎样读写工作记录。

展开「Agent 执行的命令」可以看它如何操作 SDW。示例只列出每次对话相关的命令，省略了中间的开发与阶段推进。编号、路径和版本以实际返回值为准。

## 从想法到目标

### 先记下想法 · 快速记录

> **用户**：刚才又有人说手机登录慢。先帮我记下来，今天继续做支付。
>
> **Agent**：已在「快速记录」保存“手机登录慢”，附上了这条反馈。支付计划没变。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw
sdw capture "手机登录慢" --body "又有用户反馈手机登录要等很久。"
```

</details>

### 开始一个需求 · 交付事项与指标

> **用户**：上次记的登录问题，现在开始做吧。
>
> **Agent**：已把那条记录转成交付事项。你希望改善哪项指标？
>
> **用户**：手机登录平均要 8 秒。上线后看一周，平均能降到 3 秒以内就算成功。
>
> **Agent**：已把现状、目标和观察周期写进「规划」，并建了“手机平均登录耗时”指标。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw capture list
sdw capture convert Q-001
sdw doc write intent --delivery D-001 --body "上线后首周，手机平均登录耗时从 8 秒降至 3 秒以内。"
sdw metric add "手机平均登录耗时" --delivery D-001 \
  --baseline 8 --target "<=3" --unit 秒 --window 7d
```

</details>

### 关联代码和资料 · 项目

> **用户**：服务端在 `~/work/auth`，接口说明是 `~/notes/login.md`。把它们关联起来。
>
> **Agent**：已把目录和说明文件绑定到认证服务项目。文件仍在原处，你可以在「项目与文件」查看路径。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw project add Auth --path ~/work/auth
sdw project bind P-001 --path ~/notes/login.md
sdw delivery bind D-001 --project P-001
```

</details>

## 决定怎么做

### 记录取舍 · 决策

> **用户**：为什么先合并请求，不加缓存？
>
> **Agent**：合并请求能减少一次网络往返。缓存还要处理登录状态过期的问题。
>
> **用户**：那就先合并请求。把这个理由记下来，免得下次又从头讨论。
>
> **Agent**：已在「决策」里记录你的选择、理由和暂缓缓存的原因。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw decision add "合并登录请求" --delivery D-001 \
  --alternatives "缓存登录状态" \
  --reason "减少一次网络往返，同时避免引入会话过期后的缓存失效问题。"
```

</details>

### 拆分跨项目工作 · 工作流

> **用户**：我会开两个 Agent 会话，分别改服务端和手机端。怎么让它们知道先后顺序？
>
> **Agent**：我在同一交付下建了两条工作流。手机端依赖服务端的新接口。两个会话可以分别查看自己的进度，共用同一份接口设计。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw project add Mobile --path ~/work/mobile
sdw stream add Auth --project P-001 --delivery D-001 --path ~/work/auth
sdw stream add Mobile --project P-002 --delivery D-001 --path ~/work/mobile --depends W-001
sdw doc write spec --delivery D-001 --file ~/notes/login.md
sdw next --stream W-002
```

</details>

### 约定何时等你确认 · 设置

> **用户**：这次用标准流程。我想在写代码前看实施计划，上线前看发布方案。
>
> **Agent**：请在「设置 → 审批流程 → 需要审批的阶段」勾选「构建」和「部署」，再点击「保存」。我会在动手前分别提交这两份文档，等你确认。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw config show
sdw doc write plan --delivery D-001 --body "合并登录请求，移除旧接口。"
sdw review request A-003 --base 1
```

</details>

### 在原文上提意见 · 收件箱

> **用户**：我在计划里选中了“移除旧接口”，批注问旧版 App 怎么办。
>
> **Agent**：我查过了，旧版仍在使用这个接口。第 2 版改为保留旧接口，等旧版停用后再移除。我已在原批注下回复，并重新提交审阅。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw review list --delivery D-001
sdw doc read plan --delivery D-001
sdw doc write plan --delivery D-001 --base 1 \
  --body "合并登录请求。保留旧接口，等旧版 App 停用后再移除。"
sdw review reply C-001 --body "第 2 版已为旧版 App 保留原接口。"
sdw review request A-003 --base 2
```

</details>

你在网页中确认回复后，把批注标为「解决」。在「收件箱」打开第 2 版，点击「差异」查看改动。确认后点击「批准」。这次批准只对第 2 版有效。

### 换个会话继续 · 交付概览

> **用户**：接着做手机登录优化。先告诉我上次定了什么。
>
> **Agent**：你批准了第 2 版计划，要求保留旧接口。服务端已完成，手机端还缺旧版兼容性测试。我会先补这项测试。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw delivery list
sdw status --delivery D-001
sdw doc read plan --delivery D-001
sdw next --stream W-002
```

</details>

## 上线后验证效果

### 核对发布内容 · 时间线

> **用户**：周三到底上线了哪部分？
>
> **Agent**：发布记录显示，周三只上线了服务端。手机端兼容性测试已通过，周五才发布。要看完整改动的效果，观察期应从周五算起。

<details>
<summary>Agent 执行的命令</summary>

```bash
# 两个会话在实际测试或发布完成后分别记录
sdw activity add "周三发布服务端" --stream W-001 --type release
sdw activity add "旧版兼容性测试通过" --stream W-002 --type test
sdw activity add "周五发布手机端" --stream W-002 --type release

# 回答你的问题时查阅记录
sdw activity list --delivery D-001 --type release
sdw activity list --delivery D-001 --type test
```

</details>

### 补充线上数据 · 收件箱与证据

> **用户**：上线一周了，达到目标了吗？
>
> **Agent**：我看不到线上监控，已在「收件箱」请求上线后七天的手机登录数据。这个指标还在等验证。
>
> **用户**：这是导出的 `login.csv`，每行是一次手机登录的耗时。
>
> **Agent**：这七天平均耗时 2.7 秒，达到了 3 秒以内的目标。我已保存原始文件作为证据，并把结果关联到最初的指标。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw inbox add "请提供手机端上线后七天的登录耗时" --type evidence --delivery D-001

# 收到文件并算出平均耗时后
sdw evidence add "手机端上线后首周数据" --delivery D-001 --file ./login.csv
sdw metric record M-001 --actual 2.7 --source E-001 --result met
sdw inbox done I-001
```

</details>

### 汇报结果 · 报告

> **用户**：帮我写两句周报，附上数据出处。
>
> **Agent**：手机登录平均耗时从 8 秒降到 2.7 秒，达到预期。统计覆盖手机端发布后的七天。已存入「报告」，附上发布记录和 `login.csv` 的证据编号。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw metric show M-001
sdw activity list --delivery D-001 --type release
sdw report add "手机登录优化周报" --delivery D-001 --parent M-001 --source LOG-003 \
  --body "平均登录耗时从 8 秒降至 2.7 秒，达到目标。数据覆盖周五手机端发布后的七天（发布记录 LOG-003，证据 E-001，login.csv）。"
```

</details>

### 留下可复用的经验 · 知识库

> **用户**：以后改登录接口，都要记得检查旧版 App。
>
> **Agent**：已在「知识库」记下这条约定和本次案例。下次设计接口时，可以让接手的 Agent 先查这条记录。

<details>
<summary>Agent 执行的命令</summary>

```bash
sdw knowledge add "登录接口兼容性" --parent D-001 \
  --body "移除接口前，先检查哪些旧版 App 仍在调用它。"
```

</details>

交付阶段参考 [AI-native SDLC Playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook)。SDW 保存你和 Agent 主动记录的内容，由你决定何时启动各个会话。
