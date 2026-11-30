# 雀魂手牌教练

在 Windows 桌面窗口里打开雀魂。提示板会根据自己的手牌和公开桌况比较弃牌、鸣牌、立直和攻守选择，由玩家点击牌桌。

**[下载 Windows x64 单文件版 1.9.1](https://github.com/haobowang2026/riichi-coach/releases/download/v1.9.1/RiichiCoach-1.9.1-win-x64.exe)** · [所有版本与 SHA‑256 校验文件](https://github.com/haobowang2026/riichi-coach/releases)

## 开始使用

1. 在 Windows 10 或 11 的 64 位电脑上，双击下载的 `RiichiCoach-1.9.1-win-x64.exe`。首次启动会释放本机组件，打开独立的雀魂窗口。建议把这个文件保留在方便找到的位置。
2. 在游戏窗口登录自己的雀魂账号。默认打开中文大厅，窗口上方的 **大厅** 菜单也可切换日本語和 English。提示板显示 **S42 教练 1.9.1就绪** 后即可开局。普通四人东、四人南和三人场使用 **通常规则**。
3. 想用云端时，点窗口上方的 **模型设置 → 使用 ChatGPT 登录**，在官方页面授权自己的账号，再选择账号可用的模型。云端使用该账号允许的额度，首次启动默认使用本机模式。

发行包自带 CPU 模型、Python、Node 和所需组件。桌面窗口使用微软 Edge WebView2，缺少它时会提示运行随包附带的微软在线安装程序。游戏和可选的云端推理需要网络。

## 提示板

- 常规四麻使用本机 Mortal S42。三麻会处理拔北、补摸和三家座位，采用三麻规则。本机快速提示可先显示，云端动作通过当巡合法性校验后才会标注实际模型。
- 普通四麻的订阅模式下，看到 **可立即打** 就可以出牌。早巡打孤张时，S42 的选择还须保留最低向听和最多进张。领先第二名至少 16,000 点且有人立直时，教练会比较现物、听牌张数和打点。若仍有值得进攻或同样安全的选择，会交给云端复核。在面板和赛后报告中都能看到最终建议的来源。
- 面板可以拖动、收起和调透明度。**大牌机会**会比较全手进张和目标役的进张，说明保混一色、七对子、三色同顺等路线要付出多少速度。顺位、已公开的威胁和剩余操作时间也会影响建议。
- **本场玩法** 收录 18 种多人特殊牌桌，另列 3 个通常计分的历史活动入口。可提示换三张、定缺、选星牌、强夺还牌和暗夜开锁，也会使用公开的龙标、命运牌和规则卡估算打点。[完整活动列表与提示范围](docs/activity-modes.md)

## 赛后复盘与数据

结算后，点 **牌谱文件夹** 可以查看自动保存的本机对局记录。点 **赛后复盘** 并选中记录，即可打开本地 HTML 报告。普通四麻会比较 S42 和实际选择，活动与三麻保留顺位和当时显示的建议。导入完整四人牌谱或 MJAI 时可以指定自己的起始座位。

程序、独立游戏配置、牌谱和报告位于当前 Windows 用户的 `%LOCALAPPDATA%\RiichiCoachDesktop`。其中 `data\downloads\雀魂赛后复盘` 是牌谱目录，`data\review` 是报告目录。云端授权存放在 `data\chatgpt-plan`，凭据使用 Windows 当前用户的 DPAPI 加密。启用云端后，由订阅组件向 OpenAI 发送本巡自己的手牌、公开桌况和合法动作。游戏登录与订阅授权分别保存在每位使用者自己的电脑上。

## 从源码构建

构建机需要 Windows x64、Python 3.11 或更高版本，以及 Windows .NET Framework 4.8 的 C# 编译器。运行下面的命令生成单文件发行包。脚本会下载并校验锁定的公开依赖。

```powershell
python tools/build.py
$exe = (Resolve-Path 'dist/RiichiCoach-1.9.1-win-x64.exe').Path
$report = Join-Path $env:TEMP 'riichi-coach-selftest.json'
$check = Start-Process -FilePath $exe -ArgumentList ('--self-test "' + $report + '"') -WindowStyle Hidden -Wait -PassThru
if ($check.ExitCode) { throw (Get-Content -Raw -LiteralPath $report) }
Get-Content -Raw -LiteralPath $report
```

自检从独立的临时目录启动，使用模拟牌局验证本机 S42、18 种特殊桌的提示板、结算归档及云端未登录状态。S42 状态编码器也可以通过 `tools/build-encoder.ps1` 和 Rust 重建。项目供个人非商业学习与实验使用，第三方代码、模型和运行环境分别适用随附许可。[组件与来源](THIRD_PARTY.md)
