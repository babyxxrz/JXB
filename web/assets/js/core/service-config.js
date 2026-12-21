export const SERVICE_KEY = 'jxb.services.v1';

export function validateServices(value) {
  if (!value || !['mock', 'real'].includes(value.mode)) throw new Error('请选择有效运行模式');
  const result = { mode: value.mode };
  for (const key of ['baseUrl', 'capturesUrl', 'speechUrl', 'telemetryUrl']) {
    const address = String(value[key] ?? '').trim();
    if (!address && key === 'baseUrl') throw new Error('控制 API 地址不能为空');
    if (address) {
      const url = new URL(address, location.origin);
      const protocols = key === 'telemetryUrl' ? ['ws:', 'wss:'] : ['http:', 'https:'];
      if (!protocols.includes(url.protocol) || url.username || url.password || url.hash) {
        throw new Error('地址协议或格式不正确，请检查 HTTP 和 WebSocket 地址');
      }
      result[key] = url.href.replace(/\/$/, '');
    } else result[key] = '';
  }
  return result;
}

export function loadServices() {
  try {
    const saved = localStorage.getItem(SERVICE_KEY);
    return saved ? validateServices(JSON.parse(saved)) : null;
  } catch { return null; }
}
