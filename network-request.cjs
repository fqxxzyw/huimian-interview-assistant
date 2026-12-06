const initialGlobalFetch = globalThis.fetch;

const DOMESTIC_HOSTS = new Set([
  'api.deepseek.com',
  'dashscope.aliyuncs.com',
  'ark.cn-beijing.volces.com',
  'api.siliconflow.cn'
]);

function isDomesticApiUrl(url) {
  try {
    const { hostname } = new URL(url);
    return DOMESTIC_HOSTS.has(hostname) || /^[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com$/i.test(hostname);
  } catch {
    return false;
  }
}

let directSessionPromise = null;
function getElectronTransports() {
  if (!process.versions?.electron) return null;
  // Respect unit-test mocks that replace global.fetch
  if (globalThis.fetch !== initialGlobalFetch) return null;
  try {
    const electron = require('electron');
    if (!electron?.net?.fetch || !electron?.session?.fromPartition) return null;
    if (!directSessionPromise) {
      directSessionPromise = (async () => {
        const s = electron.session.fromPartition('huimian-direct-net', { cache: false });
        await s.setProxy({ mode: 'direct' });
        return s;
      })().catch(() => null);
    }
    return {
      systemFetch: (url, opts) => electron.net.fetch(url, opts),
      directFetch: async (url, opts) => {
        const s = await directSessionPromise;
        if (!s?.fetch) throw new TypeError('direct session unavailable');
        return s.fetch(url, opts);
      }
    };
  } catch {
    return null;
  }
}

function errorCode(error) {
  const seen = new Set();
  function visit(e) {
    if (!e || typeof e !== 'object' || seen.has(e)) return '';
    seen.add(e);
    if (typeof e.code === 'string' && e.code) return e.code;
    if (typeof e.message === 'string') {
      const netErr = /net::(ERR_[A-Z0-9_]+)/.exec(e.message);
      if (netErr) return netErr[1];
    }
    if (Array.isArray(e.errors)) {
      for (const x of e.errors) {
        const found = visit(x);
        if (found) return found;
      }
    }
    return visit(e.cause);
  }
  return visit(error);
}

function isTlsErrorCode(code) {
  return /^(CERT_|DEPTH_ZERO|UNABLE_TO_VERIFY|ERR_TLS_|ERR_CERT_|ERR_SSL_)/.test(code);
}

function isTransportError(error) {
  const code = errorCode(error);
  if (error instanceof TypeError) return true;
  if (/^(EAI_|ENOTFOUND|ECONN|ETIMEDOUT|ESOCKETTIMEDOUT|EPIPE|UND_ERR_|CERT_|DEPTH_ZERO|UNABLE_TO_VERIFY|ERR_TLS_|ERR_)/.test(code)) {
    return true;
  }
  const msg = String(error?.message || '');
  return /net::ERR_|fetch failed|network error|socket hang up|timed out/i.test(msg);
}

function networkMessage(error) {
  const code = errorCode(error);
  if (['ENOTFOUND', 'EAI_AGAIN', 'ERR_NAME_NOT_RESOLVED'].includes(code)) {
    return '无法解析模型服务地址，请检查网络或 DNS';
  }
  if (['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'ESOCKETTIMEDOUT', 'ERR_CONNECTION_TIMEDOUT', 'ERR_TIMED_OUT'].includes(code)) {
    return '连接模型服务超时，请检查网络或 VPN 分流设置后重试';
  }
  if (['ERR_PROXY_CONNECTION_FAILED', 'ERR_TUNNEL_CONNECTION_FAILED', 'ERR_SOCKS_CONNECTION_FAILED'].includes(code)) {
    return '本地代理或 VPN 隧道连接异常，请检查代理软件状态后重试';
  }
  if (isTlsErrorCode(code)) {
    return '模型服务的安全证书验证失败，请检查系统时间或网络代理设置';
  }
  if (['ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'UND_ERR_SOCKET', 'ERR_CONNECTION_RESET', 'ERR_CONNECTION_REFUSED', 'ERR_CONNECTION_CLOSED', 'ERR_NETWORK_CHANGED'].includes(code)) {
    return '模型服务连接中断，请检查网络后重试';
  }
  return '无法连接模型服务，请检查网络、代理或供应商服务状态后重试';
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || new Error('aborted'));
    let timer;
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason || new Error('aborted'));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function describeNetworkFailure(error) {
  if (isTransportError(error)) return new Error(networkMessage(error));
  return error;
}

async function fetchWithNetworkRetry(url, options) {
  const signal = options?.signal;
  const electronNet = getElectronTransports();

  // In Electron:
  // - Domestic APIs (DeepSeek / Aliyun / Doubao / SiliconFlow): try DIRECT first (bypasses VPN proxy breaks),
  //   then System Proxy (for corporate proxy environments), then Node fetch.
  // - Overseas APIs (OpenAI / Groq): try System Proxy / VPN first, then DIRECT, then Node fetch.
  if (electronNet) {
    const domestic = isDomesticApiUrl(url);
    const chain = domestic
      ? [electronNet.directFetch, electronNet.systemFetch, initialGlobalFetch]
      : [electronNet.systemFetch, electronNet.directFetch, initialGlobalFetch];

    let lastError;
    for (let i = 0; i < chain.length; i++) {
      try {
        return await chain[i](url, options);
      } catch (error) {
        if (signal?.aborted || error?.name === 'AbortError') throw error;
        lastError = error;
        if (!isTransportError(error)) throw error;
        // Note: if VPN MITM proxy caused a TLS error on route 0, still try the alternate route (e.g. DIRECT)!
        if (i < chain.length - 1) {
          await delay(180, signal);
          continue;
        }
      }
    }
    throw new Error(networkMessage(lastError));
  }

  // Fallback / pure Node / mocked global.fetch path
  for (let attempt = 0; ; attempt++) {
    try {
      return await globalThis.fetch(url, options);
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      if (!isTransportError(error)) throw error;
      const code = errorCode(error);
      if (attempt === 0 && !isTlsErrorCode(code)) {
        await delay(500, signal);
        continue;
      }
      throw new Error(networkMessage(error));
    }
  }
}

module.exports = { fetchWithNetworkRetry, networkMessage, describeNetworkFailure };
