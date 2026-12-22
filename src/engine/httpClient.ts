import { ProxyAgent, fetch as undiciFetch, type Dispatcher } from 'undici';
import { execSync } from 'node:child_process';

let cachedDispatcher: Dispatcher | undefined;
let proxyInitialized = false;
let activeProxyUrl: string | null = null;

function detectWindowsSystemProxy(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    const out = execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyEnable && reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings" /v ProxyServer',
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 }
    );
    const enabled = /ProxyEnable\s+REG_DWORD\s+0x1/i.test(out);
    if (!enabled) return null;
    const serverMatch = out.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i);
    if (!serverMatch?.[1]) return null;
    const raw = serverMatch[1].trim();
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      return raw;
    }
    return `http://${raw}`;
  } catch {
    return null;
  }
}

export function getNetworkDispatcher(): Dispatcher | undefined {
  if (proxyInitialized) return cachedDispatcher;
  proxyInitialized = true;

  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    detectWindowsSystemProxy();

  if (envProxy) {
    try {
      cachedDispatcher = new ProxyAgent(envProxy);
      activeProxyUrl = envProxy;
    } catch {
      cachedDispatcher = undefined;
    }
  }
  return cachedDispatcher;
}

export function getActiveProxyStatus(): string {
  getNetworkDispatcher();
  return activeProxyUrl ? `Proxy (${activeProxyUrl})` : 'Direct';
}

export async function smartFetchJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
  } = {}
): Promise<T> {
  const dispatcher = getNetworkDispatcher();
  const timeoutMs = options.timeoutMs ?? 8000;

  const res = await undiciFetch(url, {
    method: options.method ?? 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'SolScope-MCP-Agent/1.0',
      ...(options.headers ?? {}),
    },
    body: options.body,
    dispatcher,
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} from ${url}: ${errBody.slice(0, 180)}`);
  }

  return (await res.json()) as T;
}
