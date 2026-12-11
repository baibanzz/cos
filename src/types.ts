/** 对外类型定义。 */

/** 请求错误的内部原因分类。 */
export type RequestFailureReason = 'network' | 'timeout' | 'http' | 'aborted'

/** 单个 COS 源失败原因；`ok` 时不设置。 */
export type SourceFailureReason =
  | 'network'
  | 'timeout'
  | 'http'
  | 'decrypt'
  | 'parse'
  | 'aborted'

/** 单个候选域名探测失败原因；`ok` 时不设置。 */
export type CandidateFailureReason =
  | 'network'
  | 'timeout'
  | 'http'
  | 'invalid'
  | 'rejected'
  | 'aborted'

/** 自定义 fetch 的最小结构，兼容标准 `fetch`、React Native 与测试 mock。 */
export type FetchLike = (
  url: string,
  init?: {
    method?: string
    headers?: Record<string, string>
    signal?: AbortSignal
  },
) => Promise<FetchResponseLike>

export interface FetchResponseLike {
  status: number
  text(): Promise<string>
}

/** 校验回调的入参。 */
export interface ValidateContext {
  /** 本次探测的网关地址（不含探测路径）。 */
  baseUrl: string
  /** HTTP 状态码。 */
  status: number
  /** 解析后的 JSON；非 JSON 响应为 undefined。 */
  body: unknown
  /** 从响应体中提取的 config 对象；不存在为 null。 */
  config: unknown
  /** 从发起到响应体读取完毕的耗时（ms）。 */
  latency: number
}

/** 判断一个域名是否可用；默认实现见 `defaultValidate`。 */
export type Validator = (context: ValidateContext) => boolean | Promise<boolean>

export interface TestCosOptions {
  /** 自定义可用性校验，默认为 `defaultValidate`。 */
  validate?: Validator
  /** 探测路径，默认 `/api/system/global-config`。 */
  probePath?: string
  /** 单个域名探测超时（ms），默认 4000。 */
  timeout?: number
  /** 单个 COS 文件下载超时（ms），默认 10000。 */
  downloadTimeout?: number
  /** 附加到每个请求的请求头。 */
  headers?: Record<string, string>
  /** 自定义 fetch；未传时使用全局 fetch。 */
  fetch?: FetchLike
  /** 外部取消信号；取消后 `testCos`/`testCosDetailed` 抛出 `AbortError`。 */
  signal?: AbortSignal
  /** 某个域名成功后是否 abort 其余探测，默认 true。 */
  abortOthers?: boolean
}

export interface SourceResult {
  url: string
  ok: boolean
  reason?: SourceFailureReason
  domains: string[]
  /** 下载耗时（ms）；下载失败时为从发起到失败的耗时。 */
  latency: number
  error?: string
}

export interface CandidateResult {
  baseUrl: string
  ok: boolean
  reason?: CandidateFailureReason
  status?: number
  /** 从发起到响应体读取完毕的耗时（ms）。 */
  latency: number
  config?: unknown
  error?: string
}

export interface TestCosResult {
  /** 最快通过校验的 API 地址；全部失败为 null。 */
  baseUrl: string | null
  /** 获胜域名的探测耗时（ms）；全部失败为 null。 */
  latency: number | null
  /** 获胜域名返回的 config。 */
  config: unknown
  /** 各 COS 源的下载/解密结果，按尝试顺序。 */
  sources: SourceResult[]
  /** 所有被探测的域名，按源和域名顺序。 */
  candidates: CandidateResult[]
}
