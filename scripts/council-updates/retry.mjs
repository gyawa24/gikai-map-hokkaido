// 公式サイトへの読み取り専用リクエストだけを再試行する。解析や掲載処理は繰り返さない。
import {setTimeout as sleep} from 'node:timers/promises';

const transientHTTP = new Set([408,429,500,502,503,504]);
const transientNetwork = new Set(['EAI_AGAIN','ECONNRESET','ETIMEDOUT','ECONNREFUSED','ENETUNREACH',
  'EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET']);
export function retryAfter(value,now=Date.now()) {
  if (value===null || value===undefined) return 0;
  if (/^\d+$/.test(value)) return 1000*Number(value);
  const date=Date.parse(value);
  return Number.isFinite(date) ? Math.max(0,date-now) : Infinity;
}
export async function readOfficial(url,{limit,timeout=15000,pace=700,request=fetch,
  pause=sleep,onRetry=()=>{}}={}) {
  if (!Number.isSafeInteger(limit) || limit<=0 || !url.startsWith('https://')) throw Error('公式資料の読込設定が不正');
  if (pace) await pause(pace);
  for (let attempt=1;attempt<=3;attempt++) {
    let wait=0, transient=false;
    try {
      const res=await request(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(timeout),
        headers:{'User-Agent':'Chihougikai/1.0 (+https://chihougikai.com/about)'}});
      if (res.status!==200 || !res.body) {
        transient=transientHTTP.has(res.status);
        wait=retryAfter(res.headers.get('retry-after'));
        await res.body?.cancel().catch(()=>{});
        throw Error('HTTP '+res.status);
      }
      const chunks=[];
      let size=0;
      for await (const chunk of res.body) {
        size+=chunk.byteLength;
        if (size>limit) throw Error('公式資料の容量上限を超えました');
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } catch (e) {
      const code=e.cause?.code || e.code || e.name;
      const retry=transient || e.name==='TimeoutError' || transientNetwork.has(code);
      const reason=e.message+(e.cause?.code?' '+e.cause.code:'');
      if (!retry || attempt>=3 || wait>30000) throw Error(url+' '+reason+'（'+attempt+'回取得'+
        (wait>30000?'、Retry-After が長いか不明のため次回へ':'')+'）');
      const delay=Math.max(attempt===1?2000:5000,wait);
      onRetry({host:new URL(url).host,attempt,delay,reason});
      await pause(delay);
    }
  }
}
