# cos-gateway

从 COS（或任意静态地址）下载 AES 加密的网关域名配置，解密后并发探测，返回最快可用的 API 地址。

适用于「网关地址不写死在客户端，而是从 COS 加密文件动态下发」的场景，逻辑与 SuperIM App 的域名引导保持一致。

## 安装

```bash
npm install cos-gateway
```

Node.js >= 18；浏览器和 React Native 也可用（使用各自环境的全局 `fetch`）。

## 用法

```ts
import { testCos } from 'cos-gateway'

const baseUrl = await testCos(
  ['https://bucket.cos.ap-hongkong.myqcloud.com/gsma', 'https://gitee.com/user/repo/raw/master/gsma'],
  'your-password',
)

if (baseUrl) {
  const res = await fetch(`${baseUrl}/api/user/login`, { method: 'POST' })
}
```

返回值是**第一个通过校验的网关地址**（不含末尾斜杠），全部失败时为 `null`。也导出了小写别名 `testcos`。

### 自定义校验

第三个参数传函数即可。回调收到状态码、解析后的 JSON、`config` 和耗时：

```ts
const baseUrl = await testCos(urls, password, (response) => {
  return response.status === 200 && response.config != null
})
```

默认校验与 App 一致：HTTP 200、`code === 0`、`config` 为对象。

### 选项

第三个参数也可以直接传选项对象：

```ts
const baseUrl = await testCos(urls, password, {
  timeout: 3000,              // 单个域名探测超时，默认 4000ms
  downloadTimeout: 8000,      // 单个 COS 下载超时，默认 10000ms
  probePath: '/api/system/global-config',
  headers: { 'User-Agent': 'my-app' },
  fetch: customFetch,         // 自定义 fetch（代理、测试等）
  signal: controller.signal,  // 外部取消
  abortOthers: true,          // 成功后 abort 其余探测，默认 true
})

// 第三参是校验函数时，第四参传选项
const base = await testCos(urls, password, validator, { timeout: 3000 })
```

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `validate` | `(context) => boolean \| Promise<boolean>` | `defaultValidate` | 可用性校验 |
| `probePath` | `string` | `/api/system/global-config` | 探测路径 |
| `timeout` | `number` | `4000` | 单个域名探测超时（ms） |
| `downloadTimeout` | `number` | `10000` | 单个 COS 下载超时（ms） |
| `headers` | `Record<string, string>` | — | 附加请求头 |
| `fetch` | `FetchLike` | 全局 `fetch` | 自定义 fetch |
| `signal` | `AbortSignal` | — | 外部取消，取消后抛 `AbortError` |
| `abortOthers` | `boolean` | `true` | 成功后 abort 其余探测 |

### 详细结果

`testCosDetailed` 返回完整信息，便于排查是哪个源、哪个域名失败：

```ts
import { testCosDetailed } from 'cos-gateway'

const result = await testCosDetailed(urls, password)

result.baseUrl    // string | null
result.latency    // 获胜域名耗时（ms）
result.config     // 获胜域名返回的 config
result.sources    // [{ url, ok, reason, domains, latency, error }]
result.candidates // [{ baseUrl, ok, status, reason, latency, config, error }]
```

失败原因：

- 源：`network` / `timeout` / `http` / `decrypt` / `parse` / `aborted`
- 域名：`network` / `timeout` / `http` / `invalid` / `rejected` / `aborted`

## 行为

1. COS 源按传入顺序尝试，上一个源解出的域名全部不可用才进入下一个源。
2. 同一源解出的域名**全部并发探测**，第一个通过校验的立即返回，其余请求被 abort。
3. 下载与探测各自带超时，且用 `Promise.race` 兜底：即使自定义 fetch 忽略 `AbortSignal` 也一定会返回。
4. 全部失败返回 `null`，不抛异常；只有参数非法或外部取消才抛错。
5. 域名列表会去重并过滤空字符串。

## 密文格式

COS 文件应为 OpenSSL 加盐 AES 密文（base64，可带换行），等价于：

```bash
openssl enc -aes-256-cbc -salt -a -pass pass:your-password -in domains.json
```

`domains.json` 是 JSON 字符串数组：

```json
["https://gw-a.example.com", "https://gw-b.example.com"]
```

的解密工具也单独导出：

```ts
import { decryptDomainList } from 'cos-gateway'

const domains = decryptDomainList(cipherText, password)
```

## 平台与 CORS

- Node.js 18+、浏览器、React Native 使用全局 `fetch`，无需额外依赖。
- **浏览器直连时**，COS 与网关都需要允许跨域（CORS）。若对方未配置，把请求放到服务端，或通过 `fetch` 注入自己的代理实现。
- 包内已内联 `crypto-js`，不依赖 Node 内置模块，可安全打进 RN/浏览器产物。

## 安全

解密密码等同于网关配置的读取权限，不要提交到前端仓库或公开的构建产物中；本包不会记录密码或请求内容。

## License

MIT
