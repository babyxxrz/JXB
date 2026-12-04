# 语音识别剩余工作交接文档

编写日期为 2026 年 12 月 4 日。接收对象为负责开发板部署的组员及其 Codex。

## 1. 任务范围与完成目标

完成课程 WeNet 模型在 Atlas 200I DK A2 开发板上的真实语音识别，
并让现有网页录音或上传音频后得到真实识别文字。
网页已有录音、上传、回放、文字解析和确认执行功能，继续复用这些入口。
本次交接集中于音频预处理核对、模型适配、推理服务和网页识别联调。
机械臂运动学、抓取程序、视觉检测和页面改版由对应开发人员继续负责。
语音识别本身可以在机械臂断开时单独验收。

完成标准是实际录音经过真实模型产生文字，并能在现有网页展示。
成功识别文字之后仍须由用户解析和确认，才调用既有控制接口。
HTTP 服务成功启动或返回手动填写的文本，不能作为真实模型识别验收依据。

## 2. 当前目录与仓库状态

原开发机目录如下。

```text
D:/Big3/机械臂前端界面/
  JXB/                         原有 Git 仓库及网页
  语音识别开发/                本文所在目录及语音服务代码
  WeNet/                       课程模型、词表、样例
```

交接版本已将语音代码整理到 JXB/speech。WeNet 模型、字典和样例已包含在 JXB/WeNet，课程 Word 资料在 JXB/资料。
接收 Codex 首先检查实际取得的文件。如果仓库里缺少语音代码，
需要交付方将本目录纳入同一提交后再取得完整版本。
如果本目录迁入 JXB/speech，模型路径和测试中的相对路径也需一起核对。
不要在接收电脑上照搬开发机的 D 盘绝对路径。

## 3. 文件说明

| 文件 | 当前职责 |
| --- | --- |
| server.py | 标准库 HTTP 服务，接收音频，选择本地推理或转发远程识别 |
| audio_pipeline.py | FFmpeg 解码、单声道、重采样、时长校验和 fbank |
| wenet_engine.py | 待设备核验的静态模型适配、输入填充、推理和 CTC 解码 |
| wenet_config.json | 模型路径、预处理、输入输出映射及待核验开关 |
| requirements.txt | numpy、kaldi-native-fbank 依赖 |
| test_speech.py | 音频处理、CTC 和 HTTP 转发测试 |
| 启动语音服务.bat | Windows 本地服务启动入口 |
| 启动与对接说明.md | 简明运行和配置说明 |

网页关联文件相对于 JXB 根目录如下。

| 路径 | 用途 |
| --- | --- |
| web/index.html | 工作台语音面板 |
| web/assets/js/pages/voice.js | 录音、上传、识别调用、解析及确认执行 |
| web/assets/js/core/config.js | speechUrl 和机械臂 API 模式配置 |
| web/assets/js/core/api.js | 既有控制命令和接受／拒绝返回 |

## 4. 已完成与已验证

网页能够录音、上传、回放和发送音频二进制；识别文字可以自动填入。
网页对空结果、无法连接服务、错误响应和等待超时有提示。
手动文字可用于独立验证指令解析；重新录音或上传会取消前一个识别请求。
确认执行会等待控制接口返回 accepted，然后展示是否接受。
接受指令表示控制端接收，动作完成仍以任务事件和设备状态为准。

本地已运行 python -m unittest test_speech -v，三项测试通过。
包括 sample.wav 解码为 16 kHz 单声道、fbank 形状与有限值、
无效音频拒绝、CTC 重复折叠、成功／空文字转发、格式错误和模拟超时。
浏览器已验证识别结果填充、模拟控制接受反馈、空结果，
以及识别途中重新录音后旧结果不会覆盖新录音。
浏览器识别成功分支使用了测试响应，麦克风自动测试使用模拟设备。
本地已确认 FFmpeg 可用，并安装 kaldi-native-fbank 1.23.3。
依赖在接收设备上仍需要重新准备。

真实 .om 加载、模型数值兼容性、实际识别准确率和推理耗时尚未验证。
此前课程实践环境能找到 acl 库，但没有查到可用昇腾设备。

## 5. 模型资料及版本核对

模型和字典应来自同一套课程 wenet.zip。
默认相对路径由 wenet_engine.py 所在目录解析。
默认 model 为 ../WeNet/offline_encoder.om，vocab 为 ../WeNet/vocab.txt。
sample.wav 为单声道 48 kHz、16 位、10.24 秒。
样例文件的采样率不能用于推断模型所需采样率。

开发机文件 SHA-256 如下，可用 sha256sum 核对课程文件版本。

```text
offline_encoder.om  19c64a53117db9ccb736503771c7006b16a43a22861c4dd0bbf4dd74506c813c
vocab.txt           e270c82b324f2c91ac8f28ccf9a91c7cf450ab9a8ca7168f5f85c7a7e346e3e3
sample.wav          0f42e15736a6f2561150dfebdada85d22a34e4345deb853bb7b606cddb7e00e6
```

课程截图中的样例识别文本大意为“智能语音作为智能时代人机交互的关键接口，
各行各业爆发式的场景需求驱动行业发展进入黄金期”。
实际验收请以课程原始样例音频和页面文字核对，记录标点、空格及文字差异。

## 6. 接收后的开发顺序

### A. 盘点文件和设备

先记录仓库分支、提交编号、本地修改及实际目录结构。
阅读本文、server.py、audio_pipeline.py、wenet_engine.py 和配置文件。
确认模型、字典、样例是否齐全，并核对 SHA-256。
在真实开发板检查架构、设备和环境。

```bash
uname -m
python3 --version
npu-smi info
ls -l /dev/davinci* /dev/davinci_manager 2>/dev/null
ffmpeg -version
python3 -c "import acl; print('acl import ok')"
python3 -c "from ais_bench.infer.interface import InferSession; print('InferSession import ok')"
```

命令不存在或设备文件命名不同，需要结合开发板的驱动安装方式继续诊断。
记录 CANN、驱动和推理组件版本，按现场已安装版本准备依赖。
ais_bench 组件需要使用昇腾推理接口对应版本，避免安装同名的其他项目。
在设备自己的 Python 环境执行 pip install -r requirements.txt。

### B. 查清模型规格，再修改适配

当前配置 verified=false、max_frames=0，真实调用会主动提示待核验。
默认 16 kHz、80 维 fbank、25 ms 帧长、10 ms 帧移、
sample_scale=32768 和 snip_edges=true 都是适配假设。
需通过课程原始实现、模型导出信息及设备查询核对，不能单靠默认值判断兼容。

使用 InferSession 加载模型，检查 get_inputs() 和 get_outputs() 返回描述。
例如在本目录执行以下查询，实际模型路径随目录布局调整。

```python
from ais_bench.infer.interface import InferSession
session = InferSession(0, "../WeNet/offline_encoder.om")
for item in session.get_inputs():
    print("input", item.name, item.shape, item.datatype)
for item in session.get_outputs():
    print("output", item.name, item.shape, item.datatype)
```

需要确定以下内容。

- 每个输入的顺序、名称、形状、数据类型和是否动态。
- 特征输入是否为 [1,T,F]，是否需要长度、mask 或其他输入。
- 最大 T，真实长度输入的语义，以及填充值和归一化要求。
- 特征是否需要 CMVN，采样幅值、窗函数及其他 fbank 参数是否匹配。
- 输出是词元 ID、CTC 分数还是 encoder 隐藏特征。
- 输出有效时间步是否需要按输出长度裁剪，blank 和特殊词元是否正确。

当前适配只覆盖静态 [1,T,F] 特征及可选 [1] 长度，
和 [1,T,V] CTC 分数或 [1,T] 未折叠的 CTC 路径。
token_ids 分支仍执行 CTC 折叠，已经解码的 token 序列不能直接套用该分支。
如果输出是 encoder 隐藏特征，需要找到配套 CTC 头或课程解码逻辑。
如果输出带有效长度，需要补裁剪，避免填充帧参与解码。
动态输入、多输入和额外归一化也需要按规格补齐。
按实际模型完善 wenet_engine.py 后填写配置，并将 verified 设为 true。
该开关表示人工核验完成，不能替代实际样例测试。

### C. 先跑单文件真实推理

在本目录运行，路径以实际布局为准。

```bash
python3 -c "from pathlib import Path; from wenet_engine import WeNetEngine; print(WeNetEngine().transcribe(Path('../WeNet/sample.wav').read_bytes()))"
```

逐步确认解码、特征帧数、输入 dtype、输出形状和最终文字。
需要额外诊断时记录形状和版本，不要把调试打印混进 HTTP JSON 响应。
样例通过后测试实际录制的“开始分拣”“停止任务”“设备自检”。
测试 WAV 和网页实际录音编码；样例成功不代表浏览器录音已经兼容。
当前音频超过配置时长或最大帧数会拒绝，避免截断改变指令含义。

### D. 启动设备识别服务

在开发板本目录执行。

```bash
export WENET_LOCAL=1
python3 server.py
```

另开终端，从同一开发板测试。

```bash
curl -X POST http://127.0.0.1:8010/transcribe \
  -H "Content-Type: audio/wav" \
  --data-binary @../WeNet/sample.wav
```

当前服务绑定 127.0.0.1:8010，默认只接收本机访问。
如果 Windows 网关要访问开发板，在 server.py 中将监听地址改为现场可访问的网卡地址，
或在可信实验局域网绑定 0.0.0.0，并确认端口和访问范围。
这处跨设备部署支持需要组员根据现场网络补齐。

### E. 将网页与开发板连接

推荐浏览器和 Windows 网关运行在同一台电脑，
网关再访问开发板的真实识别服务。

```text
浏览器 → Windows 语音网关 :8010 → 开发板识别服务 → 返回 text
```

Windows PowerShell 在语音目录设置并启动。

```powershell
Remove-Item Env:WENET_LOCAL -ErrorAction SilentlyContinue
$env:WENET_SERVICE_URL = "http://开发板IP:8010/transcribe"
python server.py
```

开发板需使用 WENET_LOCAL=1，Windows 网关使用远程转发模式。
两者端点不能配置成循环转发。
网页 speechUrl 当前是 http://127.0.0.1:8010/transcribe，
其中 127.0.0.1 指打开浏览器的电脑。
机械臂 API 模拟／真实模式与语音识别接入是两项独立配置。
可以先用真实识别加模拟机械臂任务验证，之后再与控制负责人联调。
网页麦克风需要浏览器允许权限，远程网页部署还需核对安全上下文。

## 7. 固定的接口约定

POST /transcribe 使用音频原始二进制请求体，非 multipart 表单。
Content-Type 使用浏览器实际格式，例如 audio/webm 或 audio/wav；
未知类型可使用 application/octet-stream。
最大上传 20 MB。当前网页等待 50 秒，转发网关等待上游 45 秒。
重复点击提交应被禁用；重新录音或上传会取消旧网页请求。
取消网页请求不保证设备计算立即终止，推理端应保持串行和资源清理。
当前本地模型 session 通过锁串行执行。

成功响应示例

```json
{"text":"开始分拣","engine":"wenet"}
```

无有效文字示例

```json
{"text":"","engine":"wenet"}
```

错误响应示例

```json
{"detail":"音频无法解码，请选择有效的录音文件"}
```

当前实现对无效请求返回 400 或 415，本地输入适配错误返回 422，
引擎不可用返回 503，上游调用失败返回 502。
GET /health 当前 recognizer_configured 只检查远程地址是否设置，
不代表模型已加载或设备可用。本地模式下该字段可能为 false。
组员可补充健康检查字段，但需保留现有上传接口兼容性。

前端支持完整匹配以下文本，忽略空白和部分中英文标点。

| 文本 | 控制 action |
| --- | --- |
| 开始分拣、启动任务 | start |
| 停止分拣、停止任务 | stop |
| 开机自检、设备自检 | self_check |

带否定或多重意图的句子保持不匹配，不要用简单包含关键词替代当前匹配。
需要支持新表达时增加明确规则及测试。
识别服务负责返回文字，控制操作仍经网页用户确认。

## 8. 接口与设备验收清单

- 运行 python3 -m unittest test_speech -v，并区分测试响应与真实模型结果。
- sample.wav 和真实中文短指令通过模型推理，记录实际文本、耗时和配置。
- 浏览器录音和上传 WAV 都可以处理。
- 空音频、坏文件、超长音频、无有效文字有合理提示。
- 服务断开、输出格式错误、上游超时不会触发控制命令。
- 识别途中重新录音或上传后，旧文字不会覆盖当前内容。
- 连续提交不会让同一 session 并发推理，也不会重复下发控制指令。
- 用户确认后页面区分 accepted=true、accepted=false 和网络失败。
- 独立识别验收后，与控制负责人验证 start、stop、self_check 的真实接受和状态反馈。

## 9. 已知限制与应关注的代码

server.py 是实验用上传网关，生产部署的请求读超时、并发资源限制、
大批量排队和客户端断连清理尚需按实际使用完善。
本地模式首次并发初始化全局 engine 的保护也可继续加固。
HTTP 转发模式会把原始音频发往上游；解码在实际识别端进行。
当前模型默认值和解码结构未经硬件验证，这是接手后的主要开发工作。
修改音频格式或返回字段前与前端开发者同步。

## 10. 交回给前端开发者的结果

提供设备分支名及提交编号、成功运行的模型和词表版本、
Python/CANN/推理组件版本、已核验配置、服务启动命令和访问地址。
附 sample.wav 与实际短指令的识别结果、错误接口样例和剩余限制。
前端开发者仍会继续修改 web，设备端修改主要集中在本语音目录。
合并前检查各自分支差异，双方对接口的修改要一起合并和验证。

## 11. 可直接发给接收方 Codex 的任务

请先阅读“语音识别交接文档-Codex先读.md”，检查当前目录和 Git 状态，
保留已有网页及语音调用流程。完成 Atlas 开发板上的真实 WeNet 适配和推理服务。
先核对模型输入输出和课程预处理参数，再修改 wenet_config.json、
audio_pipeline.py、wenet_engine.py 及必要的服务部署配置。
按本文顺序完成单文件推理、HTTP 接口和网页录音联调，
记录真实设备测试结果。模型规格不匹配时据实适配，
不要用固定文本或模拟响应替代真实推理。
用户仍在开发网页，接口兼容性需要保留，并说明必须调整的字段。
完成后报告修改文件、设备环境、启动方式、测试结果和未完成项。
