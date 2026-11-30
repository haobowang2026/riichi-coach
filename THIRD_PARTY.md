# 组件与来源

| 组件 | 版本与来源 | 随附材料 |
| --- | --- | --- |
| 向听与役种计分 | [@kobalab/majiang-core 1.4.1](https://github.com/kobalab/majiang-core) | MIT，见 `extension/LICENSE`。活动计分在通常计分上处理可见加减番。 |
| 牌桌事件格式参考 | [Akagi](https://github.com/shinkuan/Akagi) | Apache-2.0，见 `licenses/Akagi-LICENSE.txt` 和 `licenses/Akagi-NOTICE.txt`。 |
| S42.8k 模型 | [Mortal-S42 公布的推理权重和说明](https://huggingface.co/haor/Mortal-S42/tree/524981f21a929e3c3b269f65af79b84163bd02ca) | 权重 Apache-2.0，见 `s42/LICENSE`。本包使用 ONNX CPU 推理，文件 SHA-256 为 `30381bf21389e2d25d3edf48fed11bf772336ef3daeee67d1bdae7fb9dd30cb4`。 |
| Mortal v4 状态编码器 | [Equim-chan/Mortal 的固定提交](https://github.com/Equim-chan/Mortal/tree/0cff2b52982be5b1163aa9a62fb01f03ce91e0d2) | AGPL-3.0-or-later，见 `s42/LICENSE.AGPL`。完整对应源码、Cargo 锁文件和构建脚本随包提供，见 `third_party/Mortal-0cff2b5.tar.gz` 和 `tools/build-encoder.ps1`。本机推理和复盘的 Python 源码在 `s42/`。 |
| Sign in with ChatGPT DevKit | [OpenAI 固定版本](https://github.com/openai/sign-in-with-chatgpt-devkit/tree/0a36fefeb913055c8c7a1a29b63d82b96b2e841a) | `cloud/vendor/LICENSE` 和 `THIRD_PARTY_NOTICES.md`。本项目修改过的 DevKit 部分同样适用该非商业许可，文件头和 `SOURCE.txt` 标注了修改。账号能使用的云端模型和额度由服务端决定。 |
| Node.js | [Node.js 24.22.3](https://nodejs.org/en/download/archive/v24.22.3) | 发行包保留 Node 官方 `runtime/node/LICENSE`。 |
| CPython | [python-build-standalone 20261124](https://github.com/astral-sh/python-build-standalone/releases/tag/20261124)，CPython 3.12.16 x64 | Python 许可证在 `runtime/python/LICENSE.txt`。 |
| NumPy、ONNX Runtime 及 Python 依赖 | 官方 PyPI wheel，版本、下载地址和 SHA-256 见 `tools/dependencies.json` | 随包保留各 wheel 的许可证、第三方声明和 `.dist-info`。微软 C++ 运行库 DLL 采用应用本地部署。 |
| Microsoft Edge WebView2 | Microsoft.Web.WebView2 1.0.3485.44、Microsoft 签名的 Evergreen 安装程序 | SDK 许可与第三方声明随包位于 `licenses/WebView2-*`。桌面程序通过 WebView2 的扩展接口在自己的配置中加载教练。 |

本项目独立于雀魂、微软和 OpenAI。游戏内容由雀魂官方网页提供。
