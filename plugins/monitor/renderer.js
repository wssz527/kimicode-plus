/* KimiCode+ Monitor · 结构源自 bfjnbvf/kimi-code-monitor (MIT)，见同目录 LICENSE */

var Be={};function It(e,t,n=Object.getOwnPropertyDescriptor(globalThis,e)){return n&&!n.configurable?()=>{}:(Object.defineProperty(globalThis,e,{configurable:!0,enumerable:n?.enumerable??!1,writable:!0,value:t}),()=>{let o=Object.getOwnPropertyDescriptor(globalThis,e);o?.value!==t||!o.configurable||(n?Object.defineProperty(globalThis,e,n):delete globalThis[e])})}function A(e){let t=Number(e);return Number.isFinite(t)&&t>0?Math.floor(t):0}function Rn(e,t){return e!=null&&Object.hasOwn(e,t)}function D(e,t){return Rn(e,t)?e[t]:void 0}function W(e,t,n){return t==="__proto__"?Object.defineProperty(e,t,{value:n,writable:!0,enumerable:!0,configurable:!0}):e[t]=n,n}function Mn(e,t){for(let n of t)if(e?.[n]!=null)return e[n];return 0}function Le(e){let t=e&&typeof e=="object"?e:{};return{inputTokens:A(Mn(t,["inputOther","input_other","input_tokens","prompt_tokens","inputTokens"])),outputTokens:A(Mn(t,["output","output_tokens","completion_tokens","outputTokens"])),cacheReadTokens:A(Mn(t,["inputCacheRead","input_cache_read","cache_read_input_tokens","cache_read_tokens","cacheReadTokens"])),cacheCreationTokens:A(Mn(t,["inputCacheCreation","input_cache_creation","cache_creation_input_tokens","cache_creation_tokens","cacheCreationTokens"]))}}function P(e){return A(e?.inputTokens)+A(e?.cacheReadTokens)+A(e?.cacheCreationTokens)}function ut(){return{input:0,output:0,cacheRead:0}}function vo(e,t){let n=Le(t),o=P(n);return e.input+=o,e.output+=n.outputTokens,e.cacheRead+=n.cacheReadTokens,o}function _n(e){let t=P(e);return t>0?e.cacheReadTokens/t*100:null}var Vs="__secondary__";function de(e,t=1){if(e==null||e==="")return null;let n=Number(e);if(!Number.isFinite(n))return null;let o=Math.max(0,Math.min(6,Math.floor(Number(t)||0))),i=10**o,a=Math.max(0,Math.min(100,n));return(Math.floor(a*i+1e-6)/i).toFixed(o)}function Ft(e=new Date){let t=e instanceof Date?e:new Date(e),n=String(t.getFullYear()).padStart(4,"0"),o=String(t.getMonth()+1).padStart(2,"0"),i=String(t.getDate()).padStart(2,"0");return`${n}-${o}-${i}`}function En(e=new Date){let t=e instanceof Date?e:new Date(e);return`${Ft(t)}T${String(t.getHours()).padStart(2,"0")}`}function Gs(e,t,n){let o={input:0,output:0,cacheRead:0};for(let[i,a]of Object.entries(e||{}))t&&i<t||n&&i>n||(o.input+=A(a?.input),o.output+=A(a?.output),o.cacheRead+=A(a?.cacheRead));return o.totalTokens=o.input+o.output,o.cacheHitRate=o.input>0?o.cacheRead/o.input:null,o}var vr=366,xr=/^(\d{4})-(\d{2})-(\d{2})$/,Ks=864e5;function Ar(e,t,n){let o=new Date(0);return o.setUTCHours(0,0,0,0),o.setUTCFullYear(e,t-1,n),o.getUTCFullYear()!==e||o.getUTCMonth()!==t-1||o.getUTCDate()!==n?null:o}function Cr(e){let t=String(e.getUTCFullYear()).padStart(4,"0"),n=String(e.getUTCMonth()+1).padStart(2,"0"),o=String(e.getUTCDate()).padStart(2,"0");return`${t}-${n}-${o}`}function js(e){if(typeof e!="string")return null;let t=xr.exec(e);if(!t)return null;let n=Number(t[1]),o=Number(t[2]),i=Number(t[3]);return n<1||o<1||o>12||i<1||i>31?null:Ar(n,o,i)}function Qs(e,t){let n=js(e),o=js(t);if(!n||!o||o.getTime()-n.getTime()>=vr*Ks)return[];let i=[];for(let a=n.getTime();a<=o.getTime();a+=Ks)i.push(Cr(new Date(a)));return i}function K(e){let t=A(e);return t>=1e6?`${(t/1e6).toFixed(1).replace(/\.0$/,"")}M`:t>=1e3?`${(t/1e3).toFixed(1).replace(/\.0$/,"")}k`:String(t)}function Mr(e,t){let n=A(e),o=Number(t);return!Number.isFinite(o)||o<50||n===0?null:n/(o/1e3)}function Js(e,t){let n=Mr(e,t);return n==null?null:Math.round(n)}function Xs(e){if(!e||typeof e!="object")return null;if(Number.isFinite(Number(e.balanceCents)))return Math.max(0,Number(e.balanceCents)/100);let t=String(e?.status||"").toUpperCase();if(t!=="STATUS_ACTIVE"&&t!=="STATUS_ENABLED")return 0;let n=e?.balance?.amountLeft??e?.balance?.amount;if(n==null||n==="")return null;let o=Number(n);return Number.isFinite(o)?Math.max(0,o/1e8):null}function Zs(e){return e==="offline"||e==="unauthorized"?"off":e==="ratelimit"?"warn":e==="subagent"?"sub":e==="idle"?"idle":"work"}var wo=["header","input","cache","output","speed","duration","quota5h","quotaMonth","usageChart","pet","agents","external"],Rr=["full","mini","hidden"],_r=["day","week","month"],zs=["daily","input","output","cache","speed","balance"],Er=["none","console","subscription"],Ys=["none","console","subscription"],Lr=["countdown","absolute"],$r=["ttft","total"];function Dr(){return{version:6,modules:{header:{show:"hidden",span:2,stat:"balance",dataLink:"subscription"},input:{show:"full",span:1},cache:{show:"full",span:1},output:{show:"full",span:1},speed:{show:"full",span:1,durationFormat:"ttft"},duration:{show:"hidden",span:1,durationFormat:"ttft"},quota5h:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},quotaMonth:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},usageChart:{show:"full",span:2,chartRange:"week"},pet:{show:"mini",span:2,stat:"daily",sidebarTidy:!0,ballLink:"none",cacheHint:!1},agents:{show:"hidden",span:2,hiddenAgents:[]},external:{show:"hidden",span:1,hiddenAccounts:[]}},orderFull:["input","cache","output","speed","usageChart"],orderMini:["pet","quota5h","quotaMonth"],orderHidden:["header","duration","external","agents"]}}function we(e){let t=Dr(),n=e&&typeof e=="object"?e:{},o=n.modules&&typeof n.modules=="object"?{...n.modules}:{},i=n.header&&typeof n.header=="object"?n.header:null;i&&!o.header&&(o.header={show:i.showInMini===!0?"mini":i.showInMini===!1?"full":void 0,showBalance:i.showBalance,dataLink:i.balanceLink||i.dataLink});let a=Number(n.version),r=!Number.isFinite(a)||a<4,u={};for(let d of wo){if(d==="quotaMonth"&&r){u[d]={...t.modules.quotaMonth};continue}let m=t.modules[d],f=o[d]&&typeof o[d]=="object"?o[d]:{},k={show:Rr.includes(f.show)?f.show:m.show,span:f.span===2?2:1};f.span==null&&(k.span=m.span),d==="header"&&(k.span=2,k.stat=zs.includes(f.stat)?f.stat:f.showBalance===!1?"daily":m.stat,k.dataLink=Ys.includes(f.dataLink)?f.dataLink:Ys.includes(f.balanceLink)?f.balanceLink:m.dataLink),d==="usageChart"&&(k.chartRange=_r.includes(f.chartRange)?f.chartRange:m.chartRange),d==="pet"&&(k.stat=zs.includes(f.stat)?f.stat:m.stat,k.sidebarTidy=typeof f.sidebarTidy=="boolean"?f.sidebarTidy:m.sidebarTidy,k.ballLink=Er.includes(f.ballLink)?f.ballLink:m.ballLink,k.cacheHint=typeof f.cacheHint=="boolean"?f.cacheHint:m.cacheHint),(d==="speed"||d==="duration")&&(k.durationFormat=$r.includes(f.durationFormat)?f.durationFormat:m.durationFormat),d.startsWith("quota")&&(k.pace=typeof f.pace=="boolean"?f.pace:m.pace,k.resetFormat=Lr.includes(f.resetFormat)?f.resetFormat:m.resetFormat),d==="agents"&&(k.span=2,k.hiddenAgents=Array.isArray(f.hiddenAgents)?f.hiddenAgents.filter(T=>typeof T=="string"):[]),d==="external"&&(k.hiddenAccounts=Array.isArray(f.hiddenAccounts)?f.hiddenAccounts.filter(T=>typeof T=="string"):[]),u[d]=k}let c=(d,m,f)=>{let k=wo.filter(v=>u[v].show===m),T=Array.isArray(d)?[...new Set(d.filter(v=>k.includes(v)))]:[];for(let v of[...f,...wo])k.includes(v)&&!T.includes(v)&&T.push(v);return T},p=c(n.orderMini,"mini",t.orderMini).filter(d=>!r||d!=="quotaMonth");return r&&p.push("quotaMonth"),(!Number.isFinite(a)||a<6)&&p.at(-2)==="quota5h"&&p.at(-1)==="quotaMonth"&&(u.quota5h.span=1,u.quotaMonth.span=1),{version:6,modules:u,orderFull:c(n.orderFull,"full",t.orderFull),orderMini:p,orderHidden:c(n.orderHidden,"hidden",t.orderHidden)}}var ee="kimi-statusbar.config",$n="kimi-statusbar.mini",xo="ekdp-monitor-storage-changed";function ei(e,t){typeof CustomEvent=="function"&&globalThis.dispatchEvent?.(new CustomEvent(xo,{detail:{key:e,value:t}}))}function Ln(e){return e!=null&&typeof e=="object"&&!Array.isArray(e)}function Ot(e,t){let n=Ln(e)?{...e}:{};if(Ln(n.modules?.quotaWeek)&&!n.modules.quotaMonth){n.version=Math.max(4,Number(n.version)||0),n.modules={...n.modules,quotaMonth:n.modules.quotaWeek};for(let o of["orderMini","orderFull","orderHidden"])Array.isArray(n[o])&&(n[o]=n[o].map(i=>i==="quotaWeek"?"quotaMonth":i))}return{...t,...n,modules:Object.fromEntries(Object.entries(t.modules).map(([o,i])=>[o,{...i,...n.modules?.[o]}]))}}function Ao(e,t,n){if(JSON.stringify(t)===JSON.stringify(n))return e;if(!Ln(n))return n;let o=Ln(e)?{...e}:{};for(let[i,a]of Object.entries(n))JSON.stringify(t?.[i])!==JSON.stringify(a)&&(o[i]=Ao(o[i],t?.[i],a));return o}async function ti(e,t,n,o){for(let i=0;i<5;i+=1){let a=await e.get(t),r=n(a);if(!e.compareAndSet)return await o(r),r;if((await e.compareAndSet(t,a,r)).swapped)return r}throw new Error("面板设置同时发生了变化，请重试")}var ct=e=>typeof e=="string"&&(e.startsWith("kimi-statusbar.")||e.startsWith("kcm.")),se=new Map,Ro,Pt=new Map,Co=new Map;async function dt(e,t,n){let o=Ro;if(!o||!ct(e))return;let i=(Pt.get(e)||0)+1,a=Pt;a.set(e,i),$e(e,t);let r=async()=>{let c=n?await ti(o.storage,e,n,p=>o.storage.set(e,p)):t;n||(t===void 0?await o.storage.delete(e):await o.storage.set(e,t)),!(Pt!==a||a.get(e)!==i)&&($e(e,c),(e===ee||e===$n)&&ei(e,c))},u=(Co.get(e)||Promise.resolve()).then(r).catch(c=>{o.log("warn",`面板配置写入失败：${c?.message||c}`)});Co.set(e,u),await u}function ni(e,t,n,o={}){return dt(ee,t,i=>{let a=Number(t?.version),r=Number(i?.version);if(o?.migrated)return i!=null&&Number.isFinite(r)&&Number.isFinite(a)&&r>=a?i:we(Ot(i,n));let u=i!=null&&(!Number.isFinite(r)||r<a)?we(Ot(i,n)):i??n,c=Ao(u,e,t);return c&&typeof c=="object"&&Number.isFinite(a)&&(!Number.isFinite(Number(c.version))||Number(c.version)<a)&&(c.version=a),c})}function $e(e,t){ct(e)&&(t===void 0?se.delete(e):se.set(e,t))}function Nr(){try{return globalThis.localStorage}catch{return null}}var j={getItem(e){let t=String(e);return t==="kimi-locale"?Ir()?.getItem(t)??null:se.has(t)?String(se.get(t)):null},setItem:(e,t)=>{dt(String(e),String(t))},removeItem:e=>{dt(String(e),void 0)},key:e=>[...se.keys()][e]??null,get length(){return se.size},clear:()=>{for(let e of se.keys())dt(e,void 0)}},z={runtime:{getURL:e=>Be[e]||e,sendMessage:async()=>{}},storage:{local:{async get(e){let t=e==null?[...se.keys()]:Array.isArray(e)?e:[e];return Object.fromEntries(t.filter(n=>se.has(n)).map(n=>[n,se.get(n)]))},set:e=>Promise.all(Object.entries(e).map(([t,n])=>dt(t,n))),remove:e=>Promise.all((Array.isArray(e)?e:[e]).map(t=>dt(t,void 0))),clear:async()=>j.clear()}}},_o,Mo=()=>{},Ir=()=>_o||Nr();function Fr(){let e=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),t=[];if("chrome"in globalThis)return()=>{};if(t.push(It("chrome",z)),e?.configurable&&e.writable&&e.value?.getItem){let n=e.value;_o=n;let o={getItem:i=>ct(String(i))?j.getItem(i):n.getItem(i),setItem:(i,a)=>ct(String(i))?j.setItem(i,a):n.setItem(i,a),removeItem:i=>ct(String(i))?j.removeItem(i):n.removeItem(i),key:i=>n.key(i),get length(){return n.length},clear:j.clear};t.push(It("localStorage",o,e))}return()=>t.reverse().forEach(n=>n())}async function oi(e,t){Ro=e,Mo=Fr();try{let n=await e.storage.list();if(t())return;await Promise.all(n.map(async o=>{try{if(!ct(o)){await e.storage.delete(o);return}let i=await e.storage.get(o);!t()&&!Pt.has(o)&&$e(o,i)}catch{e.log("warn",`面板配置读取失败：${o}`)}}))}catch(n){e.log("warn",`面板配置读取失败：${n?.message||n}`)}}function si(){Mo(),Mo=()=>{},_o=void 0,Ro=void 0,Co=new Map,Pt=new Map,se.clear()}function ii(e){let t=typeof e=="string"?e.trim():"";if(!t||!/^https?:\/\//i.test(t))return!1;let n=globalThis.window?.open;return typeof n!="function"?!1:(n.call(globalThis.window,t,"_blank","noopener,noreferrer"),!0)}var Or=!("chrome"in globalThis),ri="rive/rive.wasm",li="rive/kimi_avatar_web-PnsTWI-X.riv",ai=[80,180],fe=null,Ht=null,qt=null,We=null,Dn=!1;function ui(e){return typeof e?.assets?.readText=="function"&&typeof e?.assets?.readDataURL=="function"}function ci(){delete Be[ri],delete Be[li]}function Pr(){if(!Or)return null;let e=globalThis.rive;return e?.Rive&&e?.RuntimeLoader?e:null}function di(e){Ht?.abort(),We=null,qt=null,Dn=!1,ci(),fe=e||null,Ht=typeof AbortController=="function"?new AbortController:null}function Eo(){if(ui(fe))return qt;let e=Pr();return e||qt}async function Hr(e){if(typeof URL?.createObjectURL=="function"&&typeof Blob=="function"){let t=URL.createObjectURL(new Blob([e],{type:"text/javascript"}));try{return await import(t)}catch(n){if(typeof Buffer=="function")return await import(`data:text/javascript;base64,${Buffer.from(e,"utf8").toString("base64")}`);throw n}finally{URL.revokeObjectURL(t)}}if(typeof Buffer=="function")return await import(`data:text/javascript;base64,${Buffer.from(e,"utf8").toString("base64")}`);throw new Error("当前运行环境不支持动态加载 Rive 模块")}function qr(e,t){return new Promise(n=>{if(t?.aborted){n(!1);return}let o,i=r=>{clearTimeout(o),t?.removeEventListener?.("abort",a),n(r)},a=()=>i(!1);o=setTimeout(()=>i(!0),e),t?.addEventListener?.("abort",a,{once:!0})})}async function Ur(e,t){let n=null;for(let o=0;o<=ai.length;o+=1){if(t?.aborted||fe!==e)return null;try{let[i,a,r]=await Promise.all([e.assets.readText("assets/rive/rive.js",{signal:t}),e.assets.readDataURL("assets/rive/rive.wasm","application/wasm",{signal:t}),e.assets.readDataURL("assets/rive/kimi_avatar_web-PnsTWI-X.riv","application/octet-stream",{signal:t})]);if(t?.aborted||fe!==e)return null;let u=await Hr(i);if(t?.aborted||fe!==e)return null;let c=u?.rive||u?.default||null;if(!c?.Rive||!c?.RuntimeLoader)throw new Error("Rive 模块缺少 Rive 或 RuntimeLoader 导出");return Be[ri]=a,Be[li]=r,qt=c,c}catch(i){if(n=i,t?.aborted||fe!==e)return null;let a=ai[o];if(a===void 0)break;if(!await qr(a,t)||fe!==e)return null}}return!t?.aborted&&fe===e&&e.log?.("warn",`吉祥物 Rive 资产按需加载失败：${n?.message||n}`),null}function fi(){let e=Eo();if(e)return Promise.resolve(e);if(We)return We;let t=fe;if(!ui(t))return t&&!Dn&&(Dn=!0,t.log?.("warn","当前宿主未提供 ctx.assets，吉祥物 Rive 将保持未加载状态")),Promise.resolve(null);let n=Ht?.signal,o=Ur(t,n);return We=o,o.then(()=>{We===o&&(We=null)}),o}function pi(){Ht?.abort(),Ht=null,fe=null,We=null,qt=null,Dn=!1,ci()}function Y(e){return e?.isTrusted===!0}function R(e){return String(e).replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t])}function Ke(e){return!Number.isFinite(e)||e<=0?"--":e<1e3?`${Math.round(e)}ms`:e<6e4?`${(e/1e3).toFixed(1)}s`:`${(e/6e4).toFixed(1)}m`}function mi(e){return e>=80?"ksb-high":e>=50?"ksb-mid":"ksb-low"}var hi={idle:"空闲",thinking:"思考中",executing:"调用中",replying:"回复中",offline:"未连接",unauthorized:"未授权",ratelimit:"限流中",subagent:"子代理"},ie=["thinking","executing","replying","subagent","ratelimit"],Br="https://www.kimi.com/code/console",Wr="https://www.kimi.com/membership/subscription?tab=quota";function Nn(e){e==="console"?window.open(Br,"_blank","noopener,noreferrer"):e==="subscription"&&window.open(Wr,"_blank","noopener,noreferrer")}function In(e){if(typeof e=="number"||typeof e=="string"&&e.trim()!==""&&Number.isFinite(Number(e))){let n=Number(e);return Number.isFinite(n)?n>=1e9&&n<1e11?Math.round(n*1e3):n>=1e11?Math.round(n):null:null}let t=Date.parse(e||"");return Number.isFinite(t)?t:null}var Kr="kimi-locale",jr="kimi-statusbar.locale",Fn="zh",zr={空闲:"Idle",思考中:"Thinking",调用中:"Executing",回复中:"Replying",未连接:"Offline",未授权:"Unauthorized",限流中:"Rate limited",子代理:"Subagent",标题行:"Header",输入:"Input",缓存命中:"Cache hit",输出:"Output",速度:"Speed",等待有效耗时样本:"Waiting for valid timing samples","最近一步输出速度（同官方调试 TPS 口径）":"Latest step output speed (same as official debug TPS)","最近一步暂无可用于计算速度的流式耗时（需 ≥50ms）":"Latest step has no stream duration for TPS (needs ≥50ms)",上轮耗时:"Last turn","最近 TTFT":"Latest TTFT",上轮总耗时:"Last turn total",耗时口径:"Duration metric","TTFT（首 token 延迟）":"TTFT (first token)","最近一步首 Token 延迟（与速度同一步），可在 ≡ 菜单切换为上轮总耗时":"Latest step time to first token (same step as speed); switch to last turn total in the ≡ menu","上轮总耗时（含 TTFT、生成与工具执行），可在 ≡ 菜单切换为 TTFT":"Last turn total duration (incl. TTFT, generation and tools); switch to TTFT in the ≡ menu","最近一步首 Token 延迟（与速度同一步）":"Latest step time to first token (same step as speed)","上轮总耗时（含 TTFT、生成与工具执行）":"Last turn total duration (incl. TTFT, generation and tools)","5h 额度":"5h quota",本月额度:"Monthly quota",消耗量:"Usage",宠物:"Pet",外部账户:"External accounts",刚刚:"just now","{count} 分钟前":"{count} min ago","{count} 小时前":"{count} h ago","{count} 天前":"{count} d ago",不支持余额查询:"balance N/A",在客户端里添加供应商后自动显示余额:"Add a provider in the client to show its balance","已配置 {count} 个供应商，暂不支持余额查询（见本模块设置）":"{count} provider(s) configured — balance query not supported yet (see this module settings)",上轮:"Last",本月:"Month","余额 --":"Balance --",余额:"Balance",加油包余额:"Booster balance",手动刷新:"manual refresh",代理:"Agents",命中:"Hit",主:"main",子:"sub",主代理:"Main agent","…等 {count} 个":"…{count} more","24h消耗":"24h usage",今日消耗:"Today's usage","7d消耗":"7d usage","30d消耗":"30d usage",本周消耗:"This week",需连接:"Connect","需连接 CLI":"CLI required","连接本地 CLI":"Connect local CLI","开启24h、7d、30d统计":"Enable 24h/7d/30d stats","正在加载数据统计…":"Loading usage stats…","暂无历史数据，从现在开始统计":"No history yet — counting starts now","本地服务连接中，正在重试…":"Connecting to local service…","连接本地服务失败，正在自动重试":"Cannot reach local service — retrying","数据显示异常，可让 Kimi 帮忙自检":"Display error — ask Kimi to run a self-check","统计中…":"Counting…","连接中…":"Connecting…",即将重置:"Resetting soon",对话缓存:"Chat cache",即将过期:"Expiring soon",将过期:"Expiring",预估剩余:"Est. left","{n} 分钟":"{n} min",缓存提醒:"Cache reminder","没有打开的 Kimi Web 页面":"No Kimi Web page is open","{days}天{hours}小时后重置":"Resets in {days}d {hours}h","{hours}小时{minutes}分钟后重置":"Resets in {hours}h {minutes}m","{totalMin}分钟后重置":"Resets in {totalMin}m","第{n}步 · 本轮结束":"Step {n} · turn ended","第{n}步":"Step {n}","子代理 {index}":"Subagent {index}","授权启动失败：{msg}":"Authorization failed to start: {msg}","额度更新失败：{msg}":"Quota update failed: {msg}","缓存命中 {pct}":"Cache hit {pct}",周日:"Sun",周一:"Mon",周二:"Tue",周三:"Wed",周四:"Thu",周五:"Fri",周六:"Sat",获取失败:"Failed",已启用:"Enabled","在扩展弹窗中配置 API Key":"Configure API Key in the extension popup","使用 kimi-code-monitor 技能，让 Kimi 配置外部账户":"Use the kimi-code-monitor skill to let Kimi configure external accounts",API余额:"API balance",暂无已配置账户:"No accounts configured",点击重置并重新拉取数据:"Click to reset and refetch","打开 Kimi Code 控制台":"Open Kimi Code console","查看 / 充值额度":"View / top up quota",刷新余额:"Refresh balance",数据时间:"as of",快照:"snapshot",模块设置:"Module settings","隐藏区 · 拖到下方启用":"Hidden · drag below to enable","展开区 · 展开时显示":"Expanded · shown when expanded","固定区 · 始终显示":"Pinned · always visible","隐藏区（顶部）":"Hidden (top)","展开区（中间）· 展开时显示":"Expanded (middle) · shown when expanded","固定区（底部）· Mini 也保留":"Pinned (bottom) · kept in Mini mode","Mini 模式：点击下方区域展开":"Mini mode: click the bottom area to expand","Kimi Status 已连接":"Kimi Status connected","编辑模式：拖拽模块排序，点 ≡ 配置，Esc 或点空白处完成":"Edit mode: drag to reorder, ≡ to configure, Esc or click blank to finish",显示:"Show",隐藏:"Hide",充值页:"Top-up page",控制台:"Console",半宽:"Half",整宽:"Full",显示代理:"Show agents",显示账户:"Show accounts",统计范围:"Range",匀速参照线:"Pace reference",重置时间显示:"Reset time format",倒计时:"Countdown",具体时间:"Absolute time",右侧数据:"Right-side stat",点击小球跳转:"Ball click link",无跳转:"None","侧栏改造（去 logo 上移）":"Sidebar tidy (hide logo)",开启:"On",关闭:"Off","点击完成 Kimi 授权":"Click to authorize Kimi","点击授权 Kimi 额度查询":"Click to authorize quota query","正在打开 Kimi 授权页…":"Opening Kimi authorization…",无法开始授权:"Cannot start authorization","授权中，完成后自动恢复":"Authorizing, resumes automatically",请在新打开的页面完成授权:"Complete authorization in the new page",授权启动失败:"Authorization failed to start","WebSocket 连续重连失败，已暂停自动重连":"WebSocket reconnect failed repeatedly, auto-reconnect paused","等待 server_hello 超时，正在重连…":"server_hello timeout, reconnecting…","Mini 模式":"Mini mode",自定义布局:"Custom layout","完成，进入编辑模式":"Done · enter edit mode","<b>点最底部这一区域</b>把面板收成一行，再点一次展开。哪些模块留在 Mini 可在编辑模式里调整。":"<b>Click the bottom area</b> to collapse the panel to one line; click again to expand. Which modules stay in Mini is adjustable in edit mode.","空闲时显示当前<b>时间</b>，工作时自动<b>计时</b>。点小球播一段动画。":"Shows the current <b>time</b> when idle and <b>counts up</b> while working. Click the ball to play an animation.",'<span class="ksb-walk-hl">长按面板任意位置</span>进入编辑模式，拖动模块到不同区域改变显示方式；点模块右上角 <b>≡</b> 调宽度和专属设置。':'<span class="ksb-walk-hl">Long-press anywhere on the panel</span> to enter edit mode. Drag modules between zones; click <b>≡</b> on a module for width and per-module settings.',"WebSocket 连接建立超时，正在重试…":"WebSocket connection timed out, retrying…","WebSocket 连接失败":"WebSocket connection failed","WebSocket 已断开（{code}{reason}），正在重连…":"WebSocket closed ({code}{reason}), reconnecting…","{date} · 主 {main} · 子 {sub}":"{date} · main {main} · sub {sub}","赠送 {granted} · 充值 {paid}":"Granted {granted} · Paid {paid}","重置 {time}":"Resets {time}",宽度:"Width",点击数据跳转:"Data click link",当前:"Current",切换:"Switch",切换失败:"Switch failed",改名:"Rename",重新授权:"Re-authorize",移除:"Remove",移除失败:"Remove failed",保存:"Save",改名失败:"Rename failed","（需重新授权）":" (needs reauth)","{name}失败：{msg}":"{name} failed: {msg}","改名失败：{msg}":"Rename failed: {msg}","移除失败：{msg}":"Remove failed: {msg}","获取失败：{msg}":"Failed: {msg}","请在授权页完成授权。":"Complete authorization in the opened page.","状态查询失败：{msg}":"Status query failed: {msg}","验证码：":"Code: ","已在新标签页打开授权页，请完成授权；关闭本弹窗不影响授权。":"The authorization page opened in a new tab — complete it there; closing this popup does not affect the process.","授权成功，状态栏会自动恢复显示。":"Authorized. The status bar will resume automatically.","授权未完成（已超时或被取消），请重试。":"Authorization not completed (timed out or cancelled) — please retry.",余额数据异常:"Abnormal balance data",窗口数据异常:"Abnormal window data","余额 {total}（赠送 {granted} · 充值 {paid}）":"Balance {total} (granted {granted} · paid {paid})","状态读取失败，请稍后刷新":"Failed to read status, please refresh","请先粘贴 API Key":"Paste an API Key first","正在验证…":"Verifying…",未授予域名访问权限:"Domain access not granted",保存失败:"Save failed",已保存:"Saved","累计命名 {calls} 次 · 输入 {input} · 输出 {output} tokens":"Named {calls} times · input {input} · output {output} tokens",尚未安装宠物:"No pets installed","下载中…":"Downloading…","安装成功，已切换为新宠物":"Installed — switched to the new pet","安装失败：{msg}":"Install failed: {msg}","已下载 ✓":"Downloaded ✓",下载失败:"Download failed","已复制 ✓":"Copied ✓","复制失败，请用下载":"Copy failed — use download","{date} · 无记录":"{date} · no record","（主 {main} · 子 {sub}）":" (main {main} · sub {sub})",读取失败:"Read failed","读取失败：{msg}":"Read failed: {msg}",导出失败:"Export failed",导出统计:"Export stats","授权本地 CLI":"Authorize local CLI","正在读取本地记录 {pct}%":"Reading local records {pct}%",本地记录已授权:"Local records authorized",状态读取失败:"Failed to read status","连接状态异常，请重试":"Connection abnormal, please retry",本地记录读取失败:"Failed to read local records","当前 Chrome 不支持目录授权":"This Chrome does not support directory access","正在恢复授权…":"Restoring access…","请选择 .kimi-code 文件夹…":"Choose the .kimi-code folder…","目录选择错误：请选择 .kimi-code 文件夹。":"Wrong folder: choose the .kimi-code folder.","连接失败，请重试":"Connection failed, please retry","断开失败，请重试":"Disconnect failed, please retry","建议路径：<code>~/.kimi-code</code><br>目录选择器中按 <b>⌘⇧.</b> 显示隐藏目录。":"Suggested path: <code>~/.kimi-code</code><br>Press <b>⌘⇧.</b> in the directory picker to show hidden folders.","建议路径：<code>%USERPROFILE%\\.kimi-code</code><br>可按 <b>Ctrl+L</b> 后粘贴路径并回车。":"Suggested path: <code>%USERPROFILE%\\.kimi-code</code><br>Press <b>Ctrl+L</b>, paste the path and press Enter.","建议路径：<code>~/.kimi-code</code><br>目录选择器中按 <b>Ctrl+H</b> 显示隐藏目录。":"Suggested path: <code>~/.kimi-code</code><br>Press <b>Ctrl+H</b> in the directory picker to show hidden folders.",统计指标:"Stats metric",活跃热力图:"Activity heatmap",起始日期:"Start date",结束日期:"End date",分享用量:"Share usage",取消:"Cancel",开启长期用量统计:"Enable long-term usage stats","授权读取本机 Kimi CLI 使用记录，用于7天、30天统计。不会保存或上传对话内容。":"Authorize reading local Kimi CLI usage records for 7-day and 30-day stats. Conversation content is never saved or uploaded.","Kimi 账户":"Kimi accounts",去授权:"Authorize","备注名（可留空，授权后可改）":"Label (optional, editable after auth)","+ 添加账户":"+ Add account","粘贴 API Key":"Paste API Key",桌面宠物:"Desktop pet","+ 添加宠物":"+ Add pet","粘贴宠物安装 bash 命令":"Paste pet install bash command",安装:"Install",宠物大小:"Pet size",重置:"Reset",放大:"Enlarge",缩小:"Shrink","新会话 AI 自动命名":"AI auto-rename for new sessions",使用模型:"Model",命名模型:"Naming model","标题带 emoji":"Emoji in title",打开:"On",检查更新:"Check for updates","推荐画廊：":"Galleries: ",用量分享卡片预览:"Usage share card preview","下载 PNG":"Download PNG",复制图片:"Copy image","面板额度条显示当前账户的 5 小时与本月额度。":"The panel quota bars show the current account's 5-hour and monthly quota.","添加后，面板「外部账户」模块会显示对应余额/额度，Key 只保存在本机扩展存储中。":'After adding, the panel "External accounts" module shows its balance/quota. Keys are stored only in local extension storage.',"到 codexpet.top 或 petdex.dev 挑选喜欢的宠物，复制它的安装命令（那段 bash），回到这里点「+ 添加宠物」粘贴即可。<br><br>宠物素材来自社区分享，其权利归属与使用限制以各发布页面为准；本扩展仅提供本地播放功能，不持有也不担保素材的任何权利。":'Pick a pet at codexpet.top or petdex.dev, copy its install command (the bash snippet), and paste it here via "+ Add pet".<br><br>Pet assets are shared by the community; their rights and usage limits belong to the respective publishers. This extension only provides local playback and holds no rights to the assets.',"读取会话的首条与最近消息，由所选模型生成简短标题写回侧边栏；手动改过的名字不会被覆盖。<br><br>开启自动命名后，新会话在第 3 轮对话结束后才命名（首轮内容太少不足以概括）。<br><br>此功能会额外消耗 token：每次重命名输入约 1500~2500 tokens（上下文有 2000 字符硬上限），输出几十到几百 tokens。下方计数器显示累计消耗。":"Reads the first and latest messages of a session and asks the selected model for a short title written back to the sidebar; manually renamed titles are never overwritten.<br><br>With auto-rename on, new sessions are named only after turn 3 (too little content earlier).<br><br>This feature consumes extra tokens: about 1500–2500 input tokens per rename (2,000-char context cap) and tens to hundreds of output tokens. The counter below shows the cumulative usage.","已开启实验性「多标签页侧栏」，页面即将刷新以生效…":'Enabled the experimental "Multi-tab sidebar"; refreshing the page to apply…',"[close]关闭":"Close",收藏:"Bookmark",取消收藏:"Remove bookmark","AI 回复":"AI reply",未命名会话:"Untitled session",按会话分组:"Group by session",最早在前:"Oldest first",最新在前:"Newest first",批量管理:"Manage",列表:"List",卡片:"Cards",全选:"Select all","删除所选（{n}）":"Delete selected ({n})",完成:"Done","暂无收藏内容。可在 AI 回复下方的操作栏中点击星标，将回复加入收藏。":"No bookmarks yet. Click the star in the action bar below an AI reply to bookmark it.",收藏详情:"Bookmark detail",用户提问:"Your question","（收藏时未记录提问）":"(question not recorded when bookmarked)","跳转到原文 →":"Jump to original →",收藏目录:"Bookmark outline",导出收藏:"Export bookmarks",收藏导出:"Bookmark export","导出于 {date} · 共 {n} 条":"Exported {date} · {n} items","Kimi Code 用量":"Kimi Code Usage",每日消耗:"Daily usage","缓存命中 {pct}%":"Cache hit {pct}%","峰值 {date} · {value}":"Peak {date} · {value}","活跃热力图 · {n} 天":"Activity heatmap · {n}d",范围汇总:"Summary",活跃天数:"Active days","{a} / {b} 天":"{a} / {b} d",日均消耗:"Daily average","{v} / 天":"{v} / day",峰值日:"Peak day",总消耗:"Total",此站点未启用面板:"Panel not enabled on this site",已在此站点启用面板:"Panel enabled on this site",在此站点启用:"Enable on this site",重新启用:"Re-enable",未授予站点访问权限:"Site access not granted",启用失败:"Failed to enable",取消失败:"Failed to disable",扩展功能:"Extensions","AI 回复收藏：点击 AI 回复下方的星标即可收藏，在侧栏随时回看；内容只保存在本地。<br><br>自动归档不活跃对话：按静默天数把不活跃的对话自动移入「已完成」，保持「进行中」列表干净。":'AI reply bookmarks: click the star below an AI reply to bookmark it and revisit from the sidebar; content stays on this device.<br><br>Auto-archive inactive chats: moves inactive sessions to "Done" after their idle days threshold, keeping the "Open" list clean.',"AI 回复收藏":"AI reply bookmarks",自动归档不活跃对话:"Auto-archive inactive chats",没有符合条件的对话:"No sessions match the rules",点击解锁自动归档:"Click to unlock auto-archive","单日对话 = 创建后不到 2 天的短会话（当天一次性任务），静默达到天数即自动归档":"Single-day = short sessions used within 2 days of creation (one-off tasks); archived automatically after the idle threshold.","多日对话 = 跨 2 天以上持续使用的会话（隔几天回来一次），静默达到天数即自动归档":"Multi-day = sessions used across more than 2 days (revisited every few days); archived automatically after the idle threshold.","所有对话 = 不论活跃跨度，只要静默达到天数就自动归档（兜底规则）":"Any session = regardless of active span, archived automatically once the idle threshold is reached (fallback rule).","每 24 小时后台自动归档一次":"Auto-archives in the background every 24 hours","每 24 小时后台自动归档一次；上次：{time}，归档 {n} 个对话":"Auto-archives every 24 hours; last run {time}, {n} sessions archived","账户 {n}":"Account {n}","单日对话，静默":"Single-day, idle ≥","多日对话，静默":"Multi-day, idle ≥","所有对话，静默":"Any session, idle ≥",天后归档:"days",重试:"Retry",清理并解锁自动归档:"Archive them & unlock auto-archive","……以及其他 {m} 个对话":"… and {m} more sessions","有 {n} 条对话待归档":"{n} sessions ready to archive",操作失败:"Operation failed",已解锁自动归档:"Auto-archive unlocked","操作失败：{msg}":"Operation failed: {msg}","已移入「已完成」{n} 个对话":'Moved {n} sessions to "Done"',"正在读取会话列表…":"Loading sessions…","已开启 Kimi Web 实验性「多标签页侧栏」，页面即将刷新…":'Enabled the Kimi Web experimental "Multi-tab sidebar"; refreshing the page…',"每 24 小时后台自动整理一次":"Tidies automatically every 24 hours","每 24 小时后台自动整理一次；上次：{time}，归档 {n} 个对话":"Tidies automatically every 24 hours; last run {time}, {n} sessions archived"};function On(){return Fn}function bi(){let e="";try{e=j?.getItem(Kr)||""}catch{e=""}e!=="zh"&&e!=="en"&&(e=globalThis.navigator?.language?.toLowerCase().startsWith("zh")?"zh":"en");let t=e!==Fn;if(Fn=e,t)try{typeof z<"u"&&z?.storage?.local&&z.storage.local.set({[jr]:e}).catch(()=>{})}catch{}return t}function l(e,t){let n=e;if(e.startsWith("[")){let i=e.indexOf("]");i>1&&(n=e.slice(i+1))}let o=Fn==="en"?zr[e]??n:n;if(t)for(let[i,a]of Object.entries(t))o=o.replaceAll(`{${i}}`,String(a));return o}function gi(e){return l(hi[e]||e)}var Lo=50;function je(){return{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheCreationTokens:0}}var s={metrics:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheCreationTokens:0,lastDuration:0,agentStatus:"idle"},sessionSamples:[],turnDurations:[],agentTotals:{main:je()},agentModels:{main:Object.create(null)},agentModelHint:Object.create(null),sessionAgentOrder:["main"],secondaryModelName:"",cliSessionSummary:{},activeSubagents:new Set,widgetConfig:we(null),els:null,lastQuotaPct:{"5h":null,month:null},quotaResetAt:{"5h":null,month:null},lastMonthQuota:null,lastWallet:null,lastWalletFetchedAt:"",usageDailyCache:{},usageHourlyCache:{},cliUsageConnected:!1,externalProviders:[],externalUnsupported:[],quotaAuthRequired:!1,petTurnActive:!1,cacheHint:{stage:"idle",lastTouchAt:0,painted:!1}};function Ut(e){if(e==="main")return l("主代理");let t=s.sessionAgentOrder.indexOf(e);return t>0?l("子代理 {index}",{index:t}):l("子代理")}function Hn(e){let t=typeof e=="string"?e.trim():"";if(t!==Vs)return t?String(t).replace(/^kimi-code\//,"").replace(/^kimi-/,""):"";let n=s.secondaryModelName||"";return n?String(n).replace(/^kimi-code\//,"").replace(/^kimi-/,""):""}function De(e){return P(e)+A(e?.outputTokens)}function ki(e){let t=D(s.agentModels,e)||{},n=Object.entries(t).sort((o,i)=>De(i[1])-De(o[1]))[0];return Hn(n?n[0]:"")}function $o(e){let t=Object.entries(D(s.agentModels,e)||{}).map(([n,o])=>({model:n,totals:o})).sort((n,o)=>De(o.totals)-De(n.totals));return t.length?t:[{model:"",totals:D(s.agentTotals,e)||je()}]}function yi(e=[]){let t=new Set(e),n=new Map;for(let o of s.sessionAgentOrder)if(!(o==="main"||t.has(o)))for(let{model:i,totals:a}of $o(o)){let r=Hn(i),u=n.get(r);u||(u={label:r,totals:je(),agents:[]},n.set(r,u)),Pn(u.totals,a),u.agents.push(o)}return[...n.values()].sort((o,i)=>De(i.totals)-De(o.totals))}function Yr(e){let t=A(e?.cacheRead);return{inputTokens:Math.max(0,A(e?.input)-t),outputTokens:A(e?.output),cacheReadTokens:t,cacheCreationTokens:0}}function Pn(e,t){return e.inputTokens+=A(t?.inputTokens),e.outputTokens+=A(t?.outputTokens),e.cacheReadTokens+=A(t?.cacheReadTokens),e.cacheCreationTokens+=A(t?.cacheCreationTokens),e}function ze(e){return D(s.agentTotals,e)||W(s.agentTotals,e,je()),D(s.agentModels,e)||W(s.agentModels,e,Object.create(null)),s.sessionAgentOrder.includes(e)||s.sessionAgentOrder.push(e),s.agentTotals[e]}function Si(e,t){let n=Object.create(null),o=je();for(let[a,r]of Object.entries(t||{})){let u=Yr(r);W(n,a,u),Pn(o,u)}W(s.agentModels,e,n),W(s.agentTotals,e,o),ze(e);let i=Object.entries(n).sort((a,r)=>De(r[1])-De(a[1]))[0];i&&W(s.agentModelHint,e,i[0])}function Ti(e,t,n){ze(e);let o=typeof t=="string"&&t.trim()?t.trim():"";o&&W(s.agentModelHint,e,o);let i=o||D(s.agentModelHint,e)||"",a=s.agentModels[e],r=D(a,i);return r||(r=W(a,i,je())),Pn(r,n),Pn(s.agentTotals[e],n),r}function wi(){let e=s.widgetConfig.modules,t=["quota5h","quotaMonth"].some(i=>e[i]?.show!=="hidden"),n=e.header?.show!=="hidden"&&e.header?.stat==="balance",o=e.pet?.show!=="hidden"&&e.pet?.stat==="balance";return t||n||o}function vi(e,t){let n=e.llmTiming&&typeof e.llmTiming=="object"?e.llmTiming:e,o=e.llmStreamDurationMs??n.llmStreamDurationMs,i=Js(t,o),a=Number(e.llmFirstTokenLatencyMs??n.llmFirstTokenLatencyMs),r=Number.isFinite(a)&&a>=0&&(e.llmFirstTokenLatencyMs??n.llmFirstTokenLatencyMs)!=null?a:null,u=Number.isFinite(Number(o))?Number(o):null;return{speed:i,ttft:r,outMs:u}}function qn(e,t="main"){let n=Le(e.usage||e.token_usage),{speed:o,ttft:i,outMs:a}=vi(e,n.outputTokens),r=P(n);s.sessionSamples.push({agentId:t,stepId:e.stepId||e.uuid||"",turnId:e.turnId||"",ordinal:Number.isFinite(Number(e.ordinal))?Number(e.ordinal):null,input:r,output:n.outputTokens,cachePct:r>0?n.cacheReadTokens/r*100:null,speed:o,ttft:i,outMs:a}),s.sessionSamples.length>Lo&&s.sessionSamples.shift()}function Bt(e,t="main"){let n=e?.stepId||e?.uuid||"";if(!n)return!1;let o=null;for(let u=s.sessionSamples.length-1;u>=0;u-=1){let c=s.sessionSamples[u];if(c.stepId===n&&(c.agentId||"main")===t){o=c;break}}if(!o)return!1;let{speed:i,ttft:a,outMs:r}=vi(e,o.output);return i===null&&a===null&&r===null?!1:((i!==null||r!==null)&&(r!==null&&(o.outMs=r),i!==null&&(o.speed=i)),a!==null&&(o.ttft=a),!0)}function xi(e){let t=Number(e.durationMs??e.duration_ms??e.duration);Number.isFinite(t)&&t>0&&(s.metrics.lastDuration=t,s.turnDurations.push(t),s.turnDurations.length>Lo&&s.turnDurations.shift());let n=s.sessionSamples[s.sessionSamples.length-1];n&&(n.turnEnd=!0)}function Ai(){let e=s.sessionSamples[s.sessionSamples.length-1];e&&(e.turnEnd=!0)}function Ci(e){s.metrics.lastDuration=e,s.turnDurations.push(e),s.turnDurations.length>Lo&&s.turnDurations.shift()}function Vr(){Object.keys(s.agentModels).forEach(e=>delete s.agentModels[e]),W(s.agentModels,"main",Object.create(null)),Object.keys(s.agentModelHint).forEach(e=>delete s.agentModelHint[e])}function Gr(){Object.keys(s.agentTotals).forEach(e=>delete s.agentTotals[e]),W(s.agentTotals,"main",je()),s.sessionAgentOrder.length=0,s.sessionAgentOrder.push("main"),Vr()}function Do(){s.metrics.inputTokens=0,s.metrics.outputTokens=0,s.metrics.cacheReadTokens=0,s.metrics.cacheCreationTokens=0,s.metrics.lastDuration=0,s.metrics.agentStatus="idle",s.sessionSamples.length=0,s.turnDurations.length=0,Gr()}var Mi={loading:"正在加载数据统计…",fresh:"暂无历史数据，从现在开始统计",connecting:"本地服务连接中，正在重试…",failing:"连接本地服务失败，正在自动重试",error:"数据显示异常，可让 Kimi 帮忙自检"},Wt={loading:"统计中…",fresh:"统计中…",connecting:"连接中…",failing:"连接中…",error:"异常"},Qr=3e4;function Ri(e={}){if(e.dispatchError||e.fileState==="加载失败")return"error";let t=String(e.wsState||"");return e.kapKnown===!1||t.startsWith("closed")||t==="等kap源"?Number(e.connectingMs)>=Qr?"failing":"connecting":e.connected||e.usageDailyOk||e.hasAccum?"ok":e.fileState==="无历史"?"fresh":"loading"}function Ei(e,t="unknown"){return t==="exhausted"||t==="unknown"&&e==="idle"?t:e}function Un(e){return e==="exhausted"?"off":e==="unknown"?"warn":Zs(e)}function Bn(e){return e==="exhausted"?_i("额度耗尽","Quota exhausted"):e==="unknown"?_i("额度未知","Quota unknown"):gi(e)}function _i(e,t){return On()==="zh"?e:t}var Li=1500,Jr={day:1,week:7,month:30},$i={day:"24h消耗",week:"7d消耗",month:"30d消耗"},Xr={"5h":300*6e4};function Zr(e,t){if(e==="month"&&s.lastMonthQuota?.period==="week")return 7*864e5;if(e==="month"&&Number.isFinite(t)){let n=new Date(t);return n.setMonth(n.getMonth()-1),t-n.getTime()}return Xr[e]}var Fi={"5h":"quota5h",month:"quotaMonth"},{metrics:ae,sessionSamples:pe,turnDurations:el,activeSubagents:tl}=s,Ne={isDisposed:()=>!1,petUpdateStatus:null,roamPetSetStatus:null,onQuotaReset:null};function Oi(e){Ne={...Ne,...e}}function Pi(){for(let e=pe.length-1;e>=0;e-=1){let t=pe[e];if((t?.agentId||"main")==="main")return t}return null}function Hi(){let e=Pi()?.speed;return Number.isFinite(e)&&e>0?e:0}function zt(e,t){let n=Math.max(0,Math.min(100,t)),o=de(n,0);s.lastQuotaPct[e]=n;let i=s.els?.quota[e];if(!i)return;let a=mi(n);i.fill&&(i.fill.style.width=`${n}%`,i.fill.className=`ksb-progress-fill ${a}`),i.pct&&(i.pct.textContent=`${o}%`,i.pct.className=`ksb-quota-pct ${a}`)}function Yt(e){s.lastQuotaPct[e]=null;let t=s.els?.quota[e];t?.fill&&(t.fill.style.width="0%",t.fill.className="ksb-progress-fill ksb-low"),t?.pct&&(t.pct.textContent="--",t.pct.className="ksb-quota-pct"),mt(e,null),H&&!["5h","month"].some(n=>Number.isFinite(s.quotaResetAt[n]))&&(clearTimeout(H),H=null)}function Vt(){let e=s.lastMonthQuota,t=s.els?.quota.month?.label;if(t){let n=On()==="en";t.textContent=e?.period==="week"?n?"Week":"本周":e?.period==="code"?n?"Code/mo":"代码月额":l("本月")}if(!e){Yt("month");return}zt("month",e.usedRatio*100),mt("month",In(e.resetAt))}function Ge(e,t){e!==void 0&&(s.lastWallet=e),e===null?s.lastWalletFetchedAt="":t&&(s.lastWalletFetchedAt=t),Qt()}function nl(){s.els&&(s.els.inputTokens&&(s.els.inputTokens.textContent=K(P(ae))),s.els.outputTokens&&(s.els.outputTokens.textContent=K(ae.outputTokens)))}function ol(){if(!s.els?.cachePct)return;let e=_n(ae);s.els.cachePct.textContent=e!=null?`${de(e)}%`:"--"}function sl(){if(!s.els)return;let e=Pi();if(s.els.speedVal){let a=Hi(),r=e?`${e.output} tokens in ${Ke(e.outMs)}${e.ttft>0?`，TTFT ${Ke(e.ttft)}`:""}`:"",u=a>0?`${l("最近一步输出速度（同官方调试 TPS 口径）")}：${r}`:e?l("最近一步暂无可用于计算速度的流式耗时（需 ≥50ms）"):l("等待有效耗时样本");s.els.speedVal.textContent=a>0?`${a}tok/s`:"--",s.els.speedVal.title=u,s.els.speedVal.setAttribute("aria-label",`${s.els.speedVal.textContent}，${u}`)}let t=e?.ttft,n=(s.widgetConfig.modules.speed?.durationFormat||"ttft")!=="total";if(s.els.durationSub&&s.els.durationVal){let a=n?t:ae.lastDuration,r=n?"TTFT":l("上轮");s.els.durationWord&&s.els.durationWord.textContent!==r&&(s.els.durationWord.textContent=r),a>0||n&&a===0?(s.els.durationVal.textContent=a===0?"0ms":Ke(a),s.els.durationSub.hidden=!1):s.els.durationSub.hidden=!0;let u=n?l("最近一步首 Token 延迟（与速度同一步），可在 ≡ 菜单切换为上轮总耗时"):l("上轮总耗时（含 TTFT、生成与工具执行），可在 ≡ 菜单切换为 TTFT");s.els.durationSub.title=u,s.els.durationSub.setAttribute("aria-label",`${r} ${Ke(a)}，${u}`)}let o=(s.widgetConfig.modules.duration?.durationFormat||"ttft")!=="total",i=o?l("最近一步首 Token 延迟（与速度同一步）"):l("上轮总耗时（含 TTFT、生成与工具执行）");if(s.els.durationLabel){let a=o?l("最近 TTFT"):l("上轮耗时");s.els.durationLabel.textContent!==a&&(s.els.durationLabel.textContent=a)}if(s.els.durationValue){let a=o?t:ae.lastDuration;s.els.durationValue.textContent=a>0?Ke(a):"--",s.els.durationValue.title=i}}var Kt="",Wn=0,ft=null,te=null;function No(e){s.els&&(s.els.statusDot&&(s.els.statusDot.className=`ksb-status-dot ksb-dot-${Un(e)}`),s.els.agentStatus&&(s.els.agentStatus.textContent=Bn(e)),Ne.petUpdateStatus?.(e),Ne.roamPetSetStatus?.(e))}function qi(){return Kt}function Qe(){te&&clearTimeout(te),te=null,ft=null,Wn=0}function N(e){if(ae.agentStatus=e,!s.els)return;let t=Ne.resolveAgentStatus?.(e)??(s.quotaAuthRequired&&e!=="offline"?"unauthorized":e);if(t===Kt){te&&(clearTimeout(te),te=null),ft=null,No(t);return}let n=Wn-Date.now();if(n<=0){Kt=t,Wn=Date.now()+Li,No(t);return}ft=t,te||(te=setTimeout(()=>{if(te=null,Ne.isDisposed())return;let o=ft;ft=null,!(o==null||o===Kt)&&(Kt=o,Wn=Date.now()+Li,No(o))},n))}var Ye=0,xe=!1,jt=!1;function Di(){if(Ye=0,Ne.isDisposed()||xe){jt=!0;return}jt=!1,nl(),ol(),sl(),N(ae.agentStatus),Bi(),Po(),Qt()}function J(){if(jt=!0,!xe){if(typeof requestAnimationFrame!="function"){Di();return}Ye||(Ye=requestAnimationFrame(Di))}}function Ui(){if(!Ye||typeof cancelAnimationFrame!="function"){Ye=0;return}cancelAnimationFrame(Ye),Ye=0}var il={input:{values:()=>pe.map(e=>e.input),fmt:e=>K(e),marks:()=>pe.map(e=>e.turnEnd===!0)},output:{values:()=>pe.map(e=>e.output),fmt:e=>K(e),marks:()=>pe.map(e=>e.turnEnd===!0)},cache:{values:()=>pe.map(e=>e.cachePct),fmt:e=>`${de(e)}%`,marks:()=>pe.map(e=>e.turnEnd===!0)},speed:{values:()=>pe.filter(e=>(e.agentId||"main")==="main").map(e=>e.speed),fmt:e=>`${e}tok/s`,marks:()=>pe.filter(e=>(e.agentId||"main")==="main").map(e=>e.turnEnd===!0)},duration:{values:()=>el,fmt:e=>Ke(e)}};function Bi(){if(s.els?.sparks)for(let[e,t]of Object.entries(il)){let n=s.els.sparks[e];al(n,t.values(),t.fmt,t.marks?.())}}var ve=0,Io=new WeakMap,Oo=new ResizeObserver(()=>{xe||ve||(ve=requestAnimationFrame(()=>{ve=0,Io=new WeakMap,Bi()}))});function al(e,t,n,o){if(!e)return;let i=t.map((_,I)=>({v:_,turn:o?.[I]===!0})).filter(_=>Number.isFinite(_.v));if(!i.length){e.replaceChildren();return}let a=i.map(_=>_.v),r=Math.max(...a),u=Math.min(0,...a),c=r-u||1,p=100,d=28,m=2,f=a.length,k=a.map((_,I)=>{let B=f===1?p/2:m+I/(f-1)*(p-2*m),Te=d-m-(_-u)/c*(d-2*m);return[B,Te]}),T=Io.get(e);(!T||T.width<=0||T.height<=0)&&(T=e.getBoundingClientRect(),Io.set(e,T));let v=T.width>0?T.width/p:1,b=T.height>0?T.height/d:1,y=(_,I,B,Te)=>`<circle class="${Te}" transform="translate(${_.toFixed(1)} ${I.toFixed(1)}) scale(${(1/v).toFixed(4)} ${(1/b).toFixed(4)})" r="${B}"/>`,M=k.map(([_,I])=>`${_.toFixed(1)},${I.toFixed(1)}`).join(" "),[O,U]=k[f-1],G=`${m},${d-m} ${M} ${O.toFixed(1)},${d-m}`,rt=f===1?p-2*m:(p-2*m)/(f-1),Se=k.map(([_,I],B)=>{let Te=_.toFixed(1),lt=Math.max(0,Math.min(p,_-rt/2)),go=Math.max(1,Math.min(p,_+rt/2)-lt),Ue=i[B].turn?l("第{n}步 · 本轮结束",{n:B+1}):l("第{n}步",{n:B+1});return`<g class="ksb-spark-pt"><line class="ksb-spark-pt-line" x1="${Te}" y1="1" x2="${Te}" y2="27" stroke="url(#${e.id}-linefade)"/>${y(_,I,2.6,"ksb-spark-pt-dot")}<rect class="ksb-spark-hit" x="${lt.toFixed(1)}" y="0" width="${go.toFixed(1)}" height="28" fill="transparent"><title>${R(Ue)} · ${R(n(a[B]))}</title></rect></g>`}).join(""),qe=k.map(([_,I],B)=>i[B].turn?y(_,I,2.2,"ksb-spark-dot"):"").join("");e.innerHTML=`
    <defs>
      <linearGradient id="${e.id}-vfade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="currentColor" stop-opacity="1"/>
        <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${e.id}-linefade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="currentColor" stop-opacity="0"/>
        <stop offset="0.15" stop-color="currentColor" stop-opacity="1"/>
        <stop offset="0.85" stop-color="currentColor" stop-opacity="1"/>
        <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${e.id}-xfade" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0"/>
        <stop offset="0.06" stop-color="#ffffff" stop-opacity="1"/>
        <stop offset="0.94" stop-color="#ffffff" stop-opacity="1"/>
        <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <mask id="${e.id}-xmask">
        <rect x="0" y="0" width="100" height="28" fill="url(#${e.id}-xfade)"/>
      </mask>
    </defs>
    <g mask="url(#${e.id}-xmask)">
      <polygon class="ksb-spark-area" points="${G}" fill="url(#${e.id}-vfade)"/>
      <polyline class="ksb-spark-line" points="${M}"/>
    </g>
    ${qe}
    ${y(O,U,2.2,"ksb-spark-dot")}
    ${Se}`}function Gt(){if(xe||!s.els?.chartBars||!s.els.chartTotal)return;if(s.els.chartBars.closest(".ksb-module")?.classList.toggle("ksb-cli-required",!s.cliUsageConnected),s.els.cliLock&&(s.els.cliLock.hidden=s.cliUsageConnected),!s.cliUsageConnected){s.els.chartTotal.textContent=s.standaloneMode?l(Wt[s.statusLevel]||Wt.loading):l("需连接"),s.els.chartHitFull&&(s.els.chartHitFull.textContent=""),s.els.chartHitShort&&(s.els.chartHitShort.textContent=""),s.els.chartBars.replaceChildren();return}let t=s.widgetConfig.modules.usageChart?.chartRange||"week",n=Jr[t]||7,o=Ft(new Date),i=new Date;i.setDate(i.getDate()-(n-1));let a=Ft(i);s.els.chartLabel&&(s.els.chartLabel.textContent=l($i[t]||$i.week)),s.els.chartBars.replaceChildren();let r,u;if(t==="day"){u=[],r={totalTokens:0,cacheHitRate:null};let d=0,m=0;for(let f=23;f>=0;f-=1){let k=En(new Date(Date.now()-f*36e5)),T=D(s.usageHourlyCache,k),v=T?T.input+T.output:0;u.push({label:`${k.slice(5,10)} ${k.slice(11)}:00`,tokens:v,subTokens:T?.sub?T.sub.input+T.sub.output:0}),d+=T?.input||0,m+=T?.cacheRead||0,r.totalTokens+=v}r.cacheHitRate=d>0?m/d:null}else r=Gs(s.usageDailyCache,a,o),u=Qs(a,o).map(d=>{let m=D(s.usageDailyCache,d);return{label:d.slice(5),tokens:m?m.input+m.output:0,subTokens:m?.sub?m.sub.input+m.sub.output:0}});s.els.chartTotal.textContent=r.totalTokens>0?K(r.totalTokens):"--";let c=r.cacheHitRate!=null?`${de(r.cacheHitRate*100)}%`:"";s.els.chartHitFull&&(s.els.chartHitFull.textContent=c?l("缓存命中 {pct}",{pct:c}):""),s.els.chartHitShort&&(s.els.chartHitShort.textContent=c);let p=Math.max(0,...u.map(d=>d.tokens));for(let{label:d,tokens:m,subTokens:f}of u){let k=m-f,T=document.createElement("span");T.className="ksb-chart-col",T.title=f>0?l("{date} · 主 {main} · 子 {sub}",{date:d,main:K(k),sub:K(f)}):`${d} · ${K(m)}`;let v=document.createElement("span");if(v.className="ksb-chart-stack",f>0&&p>0){let y=document.createElement("span");y.className="ksb-chart-bar sub",y.style.height=`${f/p*100}%`,v.append(y)}let b=document.createElement("span");b.className=f>0?"ksb-chart-bar flat":"ksb-chart-bar",b.style.height=`${Math.max(8,p>0?k/p*100:8)}%`,v.append(b),T.append(v),s.els.chartBars.append(T)}}function Po(){if(!s.els?.agentsList)return;let e=s.widgetConfig.modules.agents?.hiddenAgents||[],t=s.petTurnActive||ie.includes(ae.agentStatus),n=[],o=({isMain:i,totals:a,working:r,badge:u,name:c,title:p})=>{if(!(P(a)>0||a.outputTokens>0)&&!r&&!i)return;let m=_n(a);n.push(`
      <div class="ksb-agent-row${i?" main":""}" title="${R(p)}">
        <span class="ksb-agent-id">${u}</span>
        <span class="ksb-agent-model">${R(c)}</span>
        <span class="ksb-agent-metric m-in">${K(P(a))}</span>
        <span class="ksb-agent-metric m-out">${K(a.outputTokens)}</span>
        <span class="ksb-agent-metric m-hit">${m!=null?`${de(m)}%`:"--"}</span>
      </div>`)};if(!e.includes("main"))for(let{model:i,totals:a}of $o("main")){let r=Hn(i)||l("主代理");o({isMain:!0,totals:a,working:t,badge:`<span class="ksb-agent-badge main${t?" on":""}">${l("主")}</span>`,name:r,title:`${Ut("main")} · ${r}`})}for(let i of yi(e)){let a=i.agents.some(p=>tl.has(p)),r=i.label||l("子代理"),u=i.agents.length>1?`${r}×${i.agents.length}`:r,c=i.agents.slice(0,8).map(p=>`${Ut(p)} · ${r}`);i.agents.length>8&&c.push(l("…等 {count} 个",{count:i.agents.length})),o({isMain:!1,totals:i.totals,working:a,badge:`<span class="ksb-agent-badge sub${a?" on":""}">${l("子")}</span>`,name:u,title:c.join(`
`)})}s.els.agentsList.innerHTML=n.join("")}function Fo(e){if(e.error){let t=Wi(e.fetchedAt);return t?{main:Fo({...e,error:""}).main,sub:[l("获取失败"),t].filter(Boolean).join(" · "),note:[t,e.error].filter(Boolean).join(" · ")}:{main:l("获取失败"),sub:"",note:e.error}}if(e.kind==="balance")return{main:`${e.currency}${e.total.toFixed(2)}`,sub:"",note:l("赠送 {granted} · 充值 {paid}",{granted:`${e.currency}${e.granted.toFixed(2)}`,paid:`${e.currency}${e.paid.toFixed(2)}`})};if(e.windows?.length){let[t,n]=e.windows,o=e.windows.find(i=>i.resetAt)?.resetAt;return{main:`${de(t.pct)}%`,sub:n?`${n.label} ${de(n.pct)}%`:"",note:[e.plan,o?l("重置 {time}",{time:new Date(o).toLocaleString()}):""].filter(Boolean).join(" · ")}}return{main:e.plan||l("已启用"),sub:"",note:""}}function Wi(e){let t=Date.now()-Number(e||0);if(!Number.isFinite(t)||t<0||!e)return"";if(t<6e4)return l("刚刚");let n=Math.floor(t/6e4);if(n<60)return l("{count} 分钟前",{count:n});let o=Math.floor(n/60);return o<24?l("{count} 小时前",{count:o}):l("{count} 天前",{count:Math.floor(o/24)})}function rl(e){let t=new Date(Number(e));if(!Number.isFinite(t.getTime()))return"";let n=`${String(t.getHours()).padStart(2,"0")}:${String(t.getMinutes()).padStart(2,"0")}`,o=new Date;return t.getFullYear()===o.getFullYear()&&t.getMonth()===o.getMonth()&&t.getDate()===o.getDate()?n:`${t.getMonth()+1}-${t.getDate()} ${n}`}function ll(e){return e.windows?.length?e.windows.filter(t=>t.resetAt).map(t=>`${t.label} ${l("重置 {time}",{time:rl(t.resetAt)})}`).join(" · "):""}function pt(){if(xe)return;let e=s.widgetConfig.modules.external?.hiddenAccounts||[],t=s.externalProviders.filter(i=>!e.includes(i.id));if(s.els?.externalTitle){let i=s.els.externalTitle.closest(".ksb-external-stat"),a=t[0];if(s.els.externalTitle.textContent=a?a.name:l("外部账户"),i&&(a?.consoleUrl?i.dataset.url=a.consoleUrl:delete i.dataset.url),!a)s.els.externalValue.textContent="--",s.els.externalSub.hidden=!0;else{let r=Fo(a);s.els.externalValue.textContent=r.main,s.els.externalSub.textContent=r.sub,s.els.externalSub.hidden=!r.sub}}if(!s.els?.externalList)return;if(!t.length){let i=s.externalUnsupported.length,a=e.length&&s.externalProviders.length?l("外部账户")+" · "+l("隐藏"):s.standaloneMode?i?l("已配置 {count} 个供应商，暂不支持余额查询（见本模块设置）",{count:i}):l("在客户端里添加供应商后自动显示余额"):l("在扩展弹窗中配置 API Key");s.els.externalList.innerHTML=`<div class="ksb-external-empty">${a}</div>`;return}let n=Object.create(null);for(let i of t){let a=typeof i?.name=="string"?i.name:"";n[a]=(D(n,a)||0)+1}let o=i=>{let a=Wi(i.fetchedAt);if(i.error&&!a)return l("获取失败");if(i.kind==="balance"){let r=i.error?`${l("获取失败")} · ${a}`:l("API余额");return`<span class="ksb-external-kind">${R(r)}</span><span class="ksb-external-amount">${R(i.currency)}${i.total.toFixed(2)}</span>`}return i.windows?.length?(i.error?`<span class="ksb-external-stale">${R(`${l("获取失败")} · ${a}`)}</span>`:"")+i.windows.map(u=>`<span class="ksb-external-kind">${R(u.label)}</span><span class="ksb-external-amount">${de(u.pct)}%</span>`).join('<span class="ksb-external-sep"> · </span>'):i.plan?R(i.plan):l("已启用")};s.els.externalList.innerHTML=t.map(i=>{let a=D(n,i.name)>1?`${R(i.name)} ·${R(i.keyTail)}`:R(i.name),r=Fo(i),u=ll(i),c=i.consoleUrl?` data-url="${R(i.consoleUrl)}"`:"";return`
        <div class="ksb-external-item">
          <div class="ksb-external-row${i.consoleUrl?" ksb-clickable":""}"${c} title="${a}${r.note?` · ${R(r.note)}`:""}">
            <span class="ksb-external-name">${a}</span>
            <span class="ksb-external-value${i.error?" err":""}">${o(i)}</span>
          </div>
          ${u?`<div class="ksb-external-reset">${R(u)}</div>`:""}
        </div>`}).join("")}var Ve={daily:{label:"今日消耗",value:()=>{if(!s.cliUsageConnected)return s.standaloneMode?l(Wt[s.statusLevel]||Wt.loading):l("需连接 CLI");let e=D(s.usageDailyCache,Ft(new Date)),t=e?e.input+e.output:0;return t>0?K(t):"--"}},input:{label:"输入",value:()=>K(P(ae))},output:{label:"输出",value:()=>K(ae.outputTokens)},cache:{label:"缓存命中",value:()=>{let e=_n(ae);return e!=null?`${de(e)}%`:"--"}},speed:{label:"速度",value:()=>{let e=Hi();return e>0?`${e}tok/s`:"--"}},balance:{label:"加油包余额",display:"余额",refreshable:!0,value:()=>{let e=Xs(s.lastWallet);return e!=null?`¥${e.toFixed(2)}`:l("余额 --")}}};function Ho(){return Object.entries(Ve).map(([e,t])=>[e,t.refreshable?`${l(t.label)}（${l("手动刷新")}）`:l(t.label)])}function qo(){return[["none",l("无跳转")],["console",l("控制台")],["subscription",l("充值页")]]}function Ki(){return[["ttft",l("TTFT（首 token 延迟）")],["total",l("上轮总耗时")]]}function Qt(){dl(),Jt()}function ul(e){let t=new Date(e);if(Number.isNaN(t.getTime()))return"";let n=o=>String(o).padStart(2,"0");return`${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`}function cl(e){let t=[l(e.label)],n=s.widgetConfig.modules.header?.dataLink;n==="console"?t.push(l("打开 Kimi Code 控制台")):n==="subscription"&&t.push(l("查看 / 充值额度"));let o=s.lastWalletFetchedAt;return e.refreshable&&o&&t.push(`${l("数据时间")} ${ul(o)}（${l("快照")}）`),t.join(" · ")}function ji(e,t,n){e&&(e.textContent=t.value()),n&&(n.hidden=!t.refreshable)}function Jt(){if(!s.els?.petTotal||s.cacheHint?.painted)return;let e=(Rn(Ve,s.widgetConfig.modules.pet?.stat)?Ve[s.widgetConfig.modules.pet?.stat]:null)||Ve.daily;s.els.petLabel&&(s.els.petLabel.textContent=l(e.display||e.label)),ji(s.els.petTotalText||s.els.petTotal,e,s.els.petRefresh)}function dl(){if(!s.els?.headerStatValue)return;let e=s.widgetConfig.modules.header?.stat||"balance",t=(Rn(Ve,e)?Ve[e]:null)||Ve.balance;s.els.headerStatLabel&&(s.els.headerStatLabel.textContent=l(t.display||t.label));let n=s.widgetConfig.modules.header?.dataLink!=="none";s.els.headerStat&&(s.els.headerStat.dataset.link=n?"1":"",s.els.headerStat.title=cl(t)),ji(s.els.headerStatText||s.els.headerStatValue,t,s.els.headerRefresh)}function fl(e){let t=Math.floor(e/6e4);if(t<1)return l("即将重置");let n=Math.floor(t/60),o=t%60;if(n<1)return`${t}m`;let i=Math.floor(n/24),a=n%24;return i>=1?`${i}d${a?`${a}h`:""}`:`${n}h${o?`${o}m`:""}`}function pl(e){let t=Math.floor(e/6e4);if(t<1)return l("即将重置");let n=Math.floor(t/60);if(n<1)return`${t}m`;let o=Math.floor(n/24);return o>=1?`${o}d`:`${n}h`}function ml(e,t){let n=Math.floor(e/6e4),o=new Date(t),i=`${String(o.getMonth()+1).padStart(2,"0")}-${String(o.getDate()).padStart(2,"0")} ${String(o.getHours()).padStart(2,"0")}:${String(o.getMinutes()).padStart(2,"0")}`;if(n<1)return`${l("即将重置")}（${i}）`;let a=Math.floor(n/60),r=n%60,u=Math.floor(a/24);return`${u>=1?l("{days}天{hours}小时后重置",{days:u,hours:a%24}):a>=1?l("{hours}小时{minutes}分钟后重置",{hours:a,minutes:r}):l("{totalMin}分钟后重置",{totalMin:n})}（${i}）`}var hl=["周日","周一","周二","周三","周四","周五","周六"];function Ni(e,{short:t=!1}={}){let n=new Date(e),o=new Date,i=c=>String(c).padStart(2,"0"),a=`${i(n.getHours())}:${i(n.getMinutes())}`;if(n.getFullYear()===o.getFullYear()&&n.getMonth()===o.getMonth()&&n.getDate()===o.getDate())return a;let u=l(hl[n.getDay()]);return t?u:`${u}${a}`}var H=null;function mt(e,t){s.quotaResetAt[e]=t,bl(e);let n=s.els?.quota[e]?.reset;if(!n)return;let o=n.querySelector(".ksb-reset-full"),i=n.querySelector(".ksb-reset-short"),a=s.widgetConfig.modules[Fi[e]]?.resetFormat==="absolute";if(n.classList.toggle("ksb-abs",a),!Number.isFinite(t)){o&&(o.textContent=""),i&&(i.textContent=""),Ii(e,"");return}let r=t-Date.now();o&&(o.textContent=r>0?a?Ni(t):fl(r):l("即将重置")),i&&(i.textContent=r>0?a?Ni(t,{short:!0}):pl(r):l("即将重置")),Ii(e,ml(Math.max(r,0),t)),r<=0&&!xe&&!H&&(H=setTimeout(()=>{H=null,Ne.onQuotaReset?.()},15e3))}function bl(e){let t=s.els?.quota[e]?.pace;if(!t)return;if(s.widgetConfig.modules[Fi[e]]?.pace===!1){t.hidden=!0;return}let n=s.quotaResetAt[e],o=Zr(e,n),i=Number.isFinite(n)?n-Date.now():NaN;if(!Number.isFinite(i)||!Number.isFinite(o)||i>o){t.hidden=!0;return}let a=Math.max(0,Math.min(1,1-i/o));t.style.left=`${a*100}%`,t.hidden=!1}function Ii(e,t){let n=s.els?.quota[e]?.pct?.closest(".ksb-quota-group");n&&(n.title=t)}function zi(e){if(e!==xe){if(xe=e,!e){jt&&J(),pt(),Gt();return}Ui(),ve&&cancelAnimationFrame(ve),ve=0,H&&clearTimeout(H),H=null,Qe()}}function Yi(){H&&clearTimeout(H),H=null,s.lastMonthQuota=null,Yt("5h"),Vt(),Ge(null)}function Vi(){xe=!1,jt=!1,Ui(),te&&clearTimeout(te),te=null,ft=null,Oo.disconnect(),ve&&cancelAnimationFrame(ve),ve=0,H&&clearTimeout(H),H=null}var ht=Object.freeze({clock:1e3,settle:2e3,fallback:1e4,slow:6e4});function Gi(){return{destroy(){}}}var Bo="loading",Qi="stars",Wo="nostars",Ji=["yaoyiyao","wink","hover","hover100","wink_stop","paopao_stop"],Xi=["yaoyiyao","wink","hover","hover100"],Zi=["wink","look_right_stop"],gl=8e3,kl=1e4,ea=[120,360],C=null,Ko=null,ta=null,V="idle",ne="",ln=!1,Ze=!1,et=!1,Zt=null,Xn="",Zn=0,tn=Date.now(),gt=null,Xe=null,Yn=null,wt=!1,Vn=!0,Gn=!0,Qn=!0,nn=!1,Ie=!1,vt=!1,Xt=!1,kt=0,yt=null,Kn=0,yl=["thinking","executing","replying","subagent","ratelimit"];var jo="kimi-statusbar.petPos";var Sl=200,St=null,jn=0,Je=null,Uo=null,zn=!1,bt="",Jn=null,en=1,Ae={isDisposed:()=>!1,getSessionId:()=>""};function sa(e){Ae={...Ae,...e},Tt(),Ie=!1,nn=!1,V="idle",ne="",ln=!1,et=!1,vt=!1,Vn=!0,Gn=!0,Qn=!0,wt=!1}function xt(){return Ie||!nn||!Vn||!Gn||!Qn||ua()||!wt}function re(){return!xt()}function na(e,t){e&&e.textContent!==t&&(e.textContent=t)}function zo(){gt||!re()||(gt=setInterval(Fe,ht.clock),Fe())}function on(){gt&&clearInterval(gt),gt=null}function Fe(){if(!re()||!s.els?.petClock||!s.els.petClockNum||s.cacheHint?.painted)return;let e=o=>String(o).padStart(2,"0"),t,n="";if(yl.includes(V)){let o=Math.floor((Date.now()-tn)/1e3),i=o%60,a=Math.floor(o/60)%60,r=Math.floor(o/3600);t=r>0?`${r}:${e(a)}:${e(i)}`:`${a}:${e(i)}`}else{let o=new Date,i=o.getHours();t=`${i%12===0?12:i%12}:${e(o.getMinutes())}`,n=i<12?"AM":"PM"}s.els.petClock.hidden!==!1&&(s.els.petClock.hidden=!1),na(s.els.petClockNum,t),na(s.els.petAmpm,n)}function ia(){return tn}function aa(e){tn=e,Fe()}function Tl(e){let t=Un(e);return t==="off"?"gray":t==="warn"?"red":"blue"}function sn(){if(!re()||!s.els?.petCanvas)return;let e=Tl(V);s.els.petCanvas.dataset.appearance!==e&&(s.els.petCanvas.dataset.appearance=e)}function me(){Zt&&clearTimeout(Zt),Zt=null}function ra(){if(me(),!re()||V!=="idle"||!C||!vt)return;let e=gl+Math.random()*kl;Zt=setTimeout(()=>{if(Zt=null,!re()||V!=="idle"||ca()||!C){ra();return}let t=Zi[Math.floor(Math.random()*Zi.length)];tt(t,{returnToBase:!0})},e)}function la(){let e=s.els?.petCanvas;if(!e||e.isConnected===!1)return!1;let t=e.getBoundingClientRect?.();return t?t.width>0&&t.height>0:e.clientWidth>0||e.offsetWidth>0}function ua(){let e=s.widgetConfig.orderMini.includes("pet");return!!s.els?.widget?.classList.contains("ksb-mini")&&!e}function ca(){return!!(C?.loaded&&C?.isPlaying&&!C?.animator?.isPaused)}function wl(){return!!(C?.loaded&&ne&&ca())}function an(){Xt=!1,kt&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(kt),kt=0;try{C?.stopRendering?.()}catch{}}function un(){if(!Ie){if(!re()){on(),me(),rn();return}Xt||kt||(Xt=!0,typeof requestAnimationFrame=="function"?kt=requestAnimationFrame(()=>{kt=0,Xt=!1,X()}):(Xt=!1,X()))}}function vl(){if(typeof ResizeObserver!="function")return;let e=s.els?.petCanvas;!e||Yn===e||(Xe?.disconnect(),Yn=e,Xe=new ResizeObserver(()=>{let t=la();t!==wt&&(wt=t,un())}),Xe.observe(e))}function rn(){if(!C||!vt||xt()){an();return}if(wl()){try{C.startRendering()}catch{}return}an();try{C.drawFrame?.()}catch{}}function X(){if(wt=la(),vl(),xt()){on(),me(),rn();return}re()&&!ua()&&wt?gt||zo():(on(),me()),sn(),Vo(),!et&&ne!==fa()&&ts(),V==="idle"?ra():me(),rn()}function Qo(e){let t=!!e;t!==Vn&&(Vn=t,un())}function Jo(e){let t=e!==!1;t!==Gn&&(Gn=t,un())}function Xo(e){let t=!!e;t!==Qn&&(Qn=t,un())}function Zo(e){let t=!!e;t!==nn&&(nn=t,un())}function xl(){yt&&clearTimeout(yt),yt=null}function Tt(){xl(),Kn=0}function Yo(){an();let e=C;if(C=null,Ko=null,ne="",ln=!1,Ze=!1,et=!1,vt=!1,me(),!!e)try{e.cleanup()}catch{}}function oa(e){if(Ie||C||!e||s.els?.petCanvas!==e||yt||Kn>=ea.length)return;let t=ea[Kn];Kn+=1,yt=setTimeout(()=>{yt=null,!(Ie||C||s.els?.petCanvas!==e)&&da()},t)}function es(){Tt(),da()}function da(){let e=Eo();if(C&&s.els?.petCanvas&&s.els.petCanvas===Ko){Tt(),X();return}if(Yo(),Yn=null,Xe?.disconnect(),Xe=null,!s.els?.petCanvas){Tt(),on(),me();return}if(!e?.Rive||!e?.RuntimeLoader){if(sn(),zo(),!Ie){let o=s.els.petCanvas;fi().then(i=>{!i||Ie||s.els?.petCanvas!==o||es()})}return}let t=s.els.petCanvas,n;try{let o=z.runtime.getURL("rive/rive.wasm"),i=z.runtime.getURL("rive/kimi_avatar_web-PnsTWI-X.riv");e.RuntimeLoader.setWasmUrl(o),e.RuntimeLoader.setWasmFallbackUrl(null),n=new e.Rive({src:i,canvas:t,autoplay:!1,fit:e.Fit?.Contain,alignment:e.Alignment?.Center,onLoad:()=>{C===n&&(Tt(),vt=!0,pa(),X())},onStop:a=>{C!==n||Ze||!(Array.isArray(a?.data)?a.data:[]).includes(ne)||(an(),queueMicrotask(()=>{if(!(C!==n||Ze)){if(ne===Bo&&ie.includes(V)){tt(Bo);return}ne===Wo&&(ln=!1),et&&(et=!1,ts()),X()}}))},onLoadError:a=>{C===n&&(console.warn("[Kimi Status] 吉祥物动画加载失败",a),Yo(),oa(t))}})}catch(o){console.warn("[Kimi Status] 吉祥物动画加载失败",o),oa(t);return}C=n,Ko=t,vt=!1,sn(),X(),zo(),ta!==t&&(t.addEventListener("click",o=>{o.stopPropagation(),Y(o)&&(Al(),Nn(s.widgetConfig.modules.pet?.ballLink))}),ta=t)}function tt(e,{returnToBase:t=!1}={}){if(!(!C||xt())){me();try{Ze=!0,et=t,C.stop(),C.play(e),ne=e,rn()}catch(n){console.warn("[Kimi Status] 吉祥物动画切换失败",n)}finally{Ze=!1}}}function fa(){return ie.includes(V)?Bo:""}function ts(){if(xt())return;if(ln&&ne!==Wo){tt(Wo,{returnToBase:!0});return}let e=fa();if(!e){me(),Ze=!0;try{C?.stop()}finally{Ze=!1}ne="",et=!1,rn();return}ne===e&&C?.playingAnimationNames?.includes(e)||tt(e)}function pa(){sn(),ts()}function ns(){Xn=Ae.getSessionId(),s.petTurnActive=!!Ae.getSessionId(),Zn=Date.now()}function At(){Xn="",s.petTurnActive=!1,Zn=0}function ma(e){Xn=e||"",s.petTurnActive=!!e,Zn=Date.now()}function ha(){let e=s.petTurnActive&&Xn===Ae.getSessionId()&&Date.now()-Zn>1e3;At(),e&&Cl()}function Al(){let e=Ji[Math.floor(Math.random()*Ji.length)];tt(e,{returnToBase:!0})}function ba(){let e=Xi[Math.floor(Math.random()*Xi.length)];tt(e,{returnToBase:!0})}function Cl(){!C||xt()||ne===Qi||(ln=!0,tt(Qi,{returnToBase:!0}))}function Vo(){if(!(!re()||!s.els?.petStatusText)){if(!s.cacheHint?.painted){let e=Bn(V);s.els.petStatusText.textContent!==e&&(s.els.petStatusText.textContent=e)}s.els.petStatus.dataset.status!==V&&(s.els.petStatus.dataset.status=V)}}function eo(e){if(e===V){re()&&Vo(),sn();return}let t=V;V=e,re()&&Vo(),ie.includes(e)&&!ie.includes(t)?tn=Date.now():ie.includes(e)||(tn=Date.now()),Fe(),pa(),re()&&X()}function ga(){Ie=!0,nn=!1,Tt(),on(),me(),Xe?.disconnect(),Xe=null,Yn=null,an(),Yo(),At(),Go()}function Ml(e){try{St?.setStatus(e)}catch{}}function Rl(){return Uo||(Uo=z.storage.local.get([jo]).then(e=>{let t=e?.[jo];Jn===null&&t&&Number.isFinite(t.x)&&Number.isFinite(t.y)&&(Jn=t)}).catch(()=>{})),Uo}function _l(){if(St||Ae.isDisposed()||!zn||!bt||!document.body)return;let e=bt,t=en,n=`${e}#${t}`;if(Je&&Je.key===n)return Je.promise;let o={key:n},i=++jn;return o.promise=(async()=>{try{if(await Rl(),Ae.isDisposed()||i!==jn||!zn||e!==bt||t!==en)return;let a=await Gi({imageUrl:e,position:Jn,zIndex:9998,scale:t,look:{enabled:!0,radius:Sl},onPositionChange:r=>{Jn=r,z.storage.local.set({[jo]:r}).catch(()=>{})}});if(Ae.isDisposed()||i!==jn||!zn||e!==bt||t!==en){a.destroy();return}St=a,Ml(qi()||"idle")}catch(a){console.warn("[Kimi Status] 桌面宠物加载失败",a)}})().finally(()=>{Je===o&&(Je=null)}),Je=o,o.promise}function Go(){if(jn+=1,Je=null,!!St){try{St.destroy()}catch{}St=null}}function El(e){let t=Number(e);return Number.isFinite(t)?Math.min(150,Math.max(50,Math.round(t)))/100:1}function ka(e){if(Ae.isDisposed())return;let t=e?.enabled===!0,n=typeof e?.activeId=="string"?e.activeId:"",o=El(e?.scale),i=typeof e?.revision=="number"?e.revision:0,a=e?.assetExt==="png"?"png":"webp",r=t&&n?`/kcm/pet/active.${a}?v=${encodeURIComponent(i)}`:"",u=r!==bt||o!==en;zn=t,bt=r,en=o,u&&Go(),t&&r?_l():t||Go()}function ya(e){return!Number.isFinite(e)||e<0?"idle":e>=174e4&&e<18e5?"warn":"idle"}function Sa(e){return Number.isInteger(e)&&e>=25&&e<18e5/6e4}function Ta(e){let t=Math.max(0,Math.ceil(Number(e)/1e3)),n=Math.floor(t/60),o=t%60;return`${n}:${String(o).padStart(2,"0")}`}function wa(e){let t=String(e||"").trim().match(/^(\d+)\s*(?:minutes?|mins?|m|分钟|分)\s*(?:前|ago)?$/i);return t?Number(t[1]):null}function xa(){return s.widgetConfig?.modules?.pet?.cacheHint===!0}function $l(){return s.widgetConfig?.modules?.pet?.show!=="hidden"&&!!(s.els?.petLabel&&s.els?.petTotalText&&s.els?.petCanvas)}function Dl(){return s.metrics?.agentStatus==="idle"&&!s.quotaAuthRequired}function Nl(){return s.widgetConfig?.modules?.pet?.span!==2}function Il(){s.els?.petCanvas?.classList.remove("ksb-cache-hot"),s.els?.petTotal?.classList.remove("ksb-cache-state","ksb-cache-warn"),s.els?.petStatus?.classList.remove("ksb-cache-warn")}function to(){s.cacheHint.painted&&(s.cacheHint.painted=!1,s.els?.petRefresh?.classList.remove("ksb-cache-hide-refresh"),Il(),s.els?.petAmpm&&(s.els.petAmpm.hidden=!1),Jt(),eo(s.metrics?.agentStatus||"idle"),Fe())}function Fl(e){let t=s.els;if(!t?.petLabel||!t?.petTotalText||!t?.petStatusText||!t?.petClock||!t?.petClockNum)return;let n=Math.max(0,e-s.cacheHint.lastTouchAt);t.petLabel.textContent=l("对话缓存"),t.petTotalText.textContent=l(Nl()?"将过期":"即将过期"),t.petStatusText.textContent=l("预估剩余"),t.petClockNum.textContent=Ta(18e5-n),t.petClock.hidden=!1,t.petRefresh&&!t.petRefresh.hidden&&t.petRefresh.classList.add("ksb-cache-hide-refresh"),t.petAmpm&&(t.petAmpm.textContent="",t.petAmpm.hidden=!0),t.petCanvas?.classList.add("ksb-cache-hot"),t.petTotal?.classList.add("ksb-cache-state","ksb-cache-warn"),t.petStatus?.classList.add("ksb-cache-warn"),s.cacheHint.painted=!0}function Ol(){for(let e of document.querySelectorAll(".ksb-cache-idle-warn"))e.classList.remove("ksb-cache-idle-warn");if(xa())for(let e of document.querySelectorAll("[data-session-id]"))for(let t of e.querySelectorAll("span, time, div, small")){if(t.children.length||t.closest(".t"))continue;let n=(t.textContent||"").trim();if(!n||n.length>16)continue;let o=wa(n);Sa(o)&&t.classList.add("ksb-cache-idle-warn")}}var va=0;function Aa(e=!0){if((e||Date.now()-va>=ht.fallback)&&(Ol(),va=Date.now()),!xa()||!$l()){s.cacheHint.stage="idle",to();return}let t=Date.now(),n=s.cacheHint.lastTouchAt>0?t-s.cacheHint.lastTouchAt:-1,o=ya(n);if(!(o!=="idle"&&Dl())){s.cacheHint.stage="idle",to();return}s.cacheHint.stage=o,Fl(t)}function cn(e){let t=Date.now(),n=Number.isFinite(e)&&e>0?e:t;s.cacheHint.lastTouchAt=Math.min(t,Math.max(s.cacheHint.lastTouchAt||0,n)),s.cacheHint.stage="idle",to()}function dn(){Aa()}function os(e){s.cacheHint.lastTouchAt=Number.isFinite(e)&&e>0?e:0,s.cacheHint.stage="idle",to(),Aa()}var fn=null,pn=null;function Pl(){if(!fn||!pn)return;let e=pn.steps[pn.index].anchor();if(!e||!e.isConnected){ss();return}let t=e.getBoundingClientRect();if(t.width===0&&t.height===0){ss();return}let n=4,o=fn.querySelector(".ksb-walk-spot");o.style.left=`${t.left-n}px`,o.style.top=`${t.top-n}px`,o.style.width=`${t.width+n*2}px`,o.style.height=`${t.height+n*2}px`;let i=fn.querySelector(".ksb-walk-bubble");i.style.visibility="hidden",i.style.left="0px",i.style.top="0px";let a=i.offsetWidth,r=i.offsetHeight,u=t.right+14,c=!1;u+a>window.innerWidth-12&&(u=Math.max(12,t.left-14-a),c=!0);let p=Math.max(12,Math.min(t.top+t.height/2-r/2,window.innerHeight-r-12));i.style.left=`${u}px`,i.style.top=`${p}px`,i.style.visibility="",i.classList.toggle("ksb-walk-flip",c);let d=Math.max(16,Math.min(t.top+t.height/2-p,r-16));i.style.setProperty("--ksb-walk-arrow-y",`${d}px`)}function ss(){let e=pn?.onSkip;is(),e?.()}function Hl(e){e.key==="Escape"&&(e.stopPropagation(),ss())}function is(){document.removeEventListener("keydown",Hl,!0),window.removeEventListener("resize",Pl),fn?.remove(),fn=null,pn=null}function no(e,t,n,o){return`<button type="button" class="ksb-menu-opt${o?" ksb-on":""}" aria-pressed="${o}" data-kind="${e}" data-value="${R(String(t))}">${n}</button>`}function Ca(e,t){let n=[...e.querySelectorAll("button.ksb-menu-opt")];(t&&n.find(i=>i.dataset.kind===t.kind&&i.dataset.value===t.value)||n.find(i=>i.getAttribute("aria-pressed")==="true")||n[0])?.focus?.()}function Ma(e,t){let n={ArrowUp:-1,ArrowDown:1,ArrowLeft:-1,ArrowRight:1}[e.key];if(!n)return;let a=[...((e.key==="ArrowLeft"||e.key==="ArrowRight")&&e.target.closest?.(".ksb-menu-opts")||t).querySelectorAll("button.ksb-menu-opt")];if(!a.length)return;let r=a.indexOf(e.target);e.preventDefault(),e.stopPropagation(),a[(r+n+a.length)%a.length].focus()}var _a="kimi-statusbar.mini";var ls="kimi-statusbar.config",us={header:"标题行",input:"输入",cache:"缓存命中",output:"输出",speed:"速度",duration:"上轮耗时",quota5h:"5h 额度",quotaMonth:"本月额度",usageChart:"消耗量",pet:"宠物",agents:"子代理",external:"外部账户"},q=!1,Ce=null,Ct=null,mn=null,E=null,bn=!1,L={isDisposed:()=>!1,manualRefresh:()=>{},beginOAuth:()=>{},fetchQuota:()=>{},fetchExternalProviders:()=>{},cliLockAccumulate:!1,disableCacheHint:!1,enableSidebarTidyMenu:!1,onConfigChange:null};function Ea(e){L={...L,...e}}function Ra(e,t){return`
    <div class="ksb-quota-group">
      <div class="ksb-quota-head">
        <span class="ksb-quota-label" id="ksb-${e}-label">${t}</span>
        <span class="ksb-reset" id="ksb-${e}-reset"><span class="ksb-reset-full"></span><span class="ksb-reset-short"></span></span>
        <span class="ksb-quota-pct" id="ksb-${e}-pct">--</span>
      </div>
      <div class="ksb-progress" id="ksb-${e}-progress"><div class="ksb-progress-fill ksb-low" id="ksb-${e}-fill" style="width:0%"></div><span class="ksb-pace" id="ksb-${e}-pace" hidden></span></div>
    </div>`}var ql={input:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${l("输入")}</span>
      <span class="ksb-stat-value" id="ksb-input-tokens">0</span>
    </div>
    <svg class="ksb-spark ksb-spark-input" id="ksb-input-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,cache:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${l("缓存命中")}</span>
      <span class="ksb-stat-value" id="ksb-cache-pct">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-cache" id="ksb-cache-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,output:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${l("输出")}</span>
      <span class="ksb-stat-value" id="ksb-output-tokens">0</span>
    </div>
    <svg class="ksb-spark ksb-spark-output" id="ksb-output-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,speed:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${l("速度")}<span class="ksb-stat-sub" id="ksb-duration-sub" hidden><span class="ksb-duration-word" id="ksb-duration-word">TTFT</span><span id="ksb-duration-val"></span></span></span>
      <span class="ksb-stat-value" id="ksb-speed-val">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-speed" id="ksb-speed-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,duration:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label" id="ksb-duration-label">${l("最近 TTFT")}</span>
      <span class="ksb-stat-value" id="ksb-duration-value">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-duration" id="ksb-duration-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,quota5h:()=>Ra("5h","5h"),quotaMonth:()=>Ra("month",l("本月")),pet:()=>`
    <div class="ksb-pet">
      <div class="ksb-pet-clip"><canvas class="ksb-pet-canvas" id="ksb-pet-canvas" width="112" height="112"></canvas></div>
      <div class="ksb-pet-stats">
        <div class="ksb-pet-total-row">
          <span class="ksb-pet-label-row">
            <span class="ksb-quota-label" id="ksb-pet-label">${l("今日消耗")}</span>
            <button type="button" class="ksb-stat-refresh" id="ksb-pet-stat-refresh" title="${l("刷新余额")}" hidden>${La}</button>
          </span>
          <span class="ksb-pet-total" id="ksb-pet-total">
            <span id="ksb-pet-total-text">--</span>
          </span>
        </div>
        <span class="ksb-pet-status" id="ksb-pet-status" data-status="idle"><span id="ksb-pet-status-text">${l("空闲")}</span><span class="ksb-pet-clock" id="ksb-pet-clock" hidden><span id="ksb-pet-clock-num"></span><span id="ksb-pet-ampm"></span></span></span>
      </div>
    </div>`,usageChart:()=>`
    <div class="ksb-chart">
      <div class="ksb-chart-head">
        <span class="ksb-quota-label" id="ksb-chart-label">${l("本周消耗")}</span>
        <span class="ksb-chart-hit"><span class="ksb-chart-hit-full" id="ksb-chart-hit-full"></span><span class="ksb-chart-hit-short" id="ksb-chart-hit-short"></span></span>
      </div>
      <span class="ksb-chart-total" id="ksb-chart-total">--</span>
      <div class="ksb-chart-bars" id="ksb-chart-bars"></div>
    </div>
    ${L.cliLockAccumulate?`<button type="button" class="ksb-cli-lock" id="ksb-cli-lock" disabled>
      <span id="ksb-status-sentence">${l("正在加载数据统计…")}</span><small id="kcm-data-status"></small>
    </button>`:`<button type="button" class="ksb-cli-lock" id="ksb-cli-lock">
      <span>${l("连接本地 CLI")}</span><small>${l("开启24h、7d、30d统计")}</small>
    </button>`}`,agents:()=>`
    <div class="ksb-agents">
      <div class="ksb-agents-head">
        <span class="ksb-quota-label">${l("代理")}</span>
        <span class="ksb-agent-metric m-in">${l("输入")}</span>
        <span class="ksb-agent-metric m-out">${l("输出")}</span>
        <span class="ksb-agent-metric m-hit">${l("命中")}</span>
      </div>
      <div class="ksb-agents-list" id="ksb-agents-list"></div>
    </div>`,external:()=>`
    <div class="ksb-stat ksb-external-stat">
      <span class="ksb-stat-label"><span id="ksb-external-title">${l("外部账户")}</span><span class="ksb-stat-sub" id="ksb-external-sub" hidden></span></span>
      <span class="ksb-stat-value" id="ksb-external-value">--</span>
    </div>
    <div class="ksb-agents ksb-external-full">
      <div class="ksb-agents-head">
        <span class="ksb-quota-label">${l("外部账户")}</span>
      </div>
      <div class="ksb-external-list" id="ksb-external-list"></div>
    </div>`},La='<svg class="ksb-stat-refresh-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.4 8a5.4 5.4 0 1 1-1.6-3.85" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M13.3 1.7v3.1h-3.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';function Ul(){return`
    <div class="ksb-header">
      <span class="ksb-status-dot ksb-dot-idle" id="ksb-status-dot"></span>
      <span class="ksb-title" title="${l("点击重置并重新拉取数据")}"><span class="ksb-title-long">Kimi Code</span><span class="ksb-title-brief">Kimi</span></span>
      <span class="ksb-agent-status" id="ksb-agent-status">${l("空闲")}</span>
      <span class="ksb-header-stat" id="ksb-header-stat">
        <span class="ksb-header-stat-label" id="ksb-header-stat-label">${l("余额")}</span>
        <span class="ksb-header-stat-value" id="ksb-header-stat-value">
          <button type="button" class="ksb-stat-refresh" id="ksb-header-stat-refresh" title="${l("刷新余额")}" hidden>${La}</button>
          <span id="ksb-header-stat-text">--</span>
        </span>
      </span>
    </div>`}function as(e){let t=document.createElement("div");t.className="ksb-module"+(s.widgetConfig.modules[e]?.span===2?" ksb-span-2":""),t.dataset.module=e,t.innerHTML=`${e==="header"?Ul():ql[e]()}<button type="button" class="ksb-module-badge" aria-label="${l(us[e])} · ${l("模块设置")}" aria-controls="ksb-edit-menu" aria-expanded="false" title="${l("模块设置")}">≡</button>`,t.querySelector(".ksb-module-badge").addEventListener("click",n=>{n.stopPropagation(),Y(n)&&q&&Fa(e)}),t.addEventListener("pointerdown",n=>Zl(n,t));for(let n of t.querySelectorAll(".ksb-stat-refresh"))n.addEventListener("click",o=>{o.stopPropagation(),!(q||n.classList.contains("spinning"))&&(n.classList.add("spinning"),L.refreshBalance?.(),setTimeout(()=>n.classList.remove("spinning"),1200))});return e==="header"&&(t.querySelector(".ksb-title").addEventListener("click",n=>{n.stopPropagation(),Y(n)&&!q&&L.manualRefresh()}),t.querySelector(".ksb-header-stat")?.addEventListener("click",n=>{n.stopPropagation(),!(!Y(n)||q)&&Nn(s.widgetConfig.modules.header?.dataLink)})),e==="usageChart"&&t.querySelector(".ksb-cli-lock")?.addEventListener("click",n=>{n.stopPropagation(),!(!Y(n)||q||L.cliLockAccumulate)&&z.runtime.sendMessage({type:"cli.usage.open_settings"}).catch(()=>{})}),t}function rs(e){let t=document.createElement("span");return t.className="ksb-zone-label",t.textContent=e,t}function Bl(e){let t=e.querySelector(".ksb-region-full"),n=e.querySelector(".ksb-region-mini");if(t.replaceChildren(),n.replaceChildren(),e.querySelector(".ksb-region-hidden")?.remove(),q){let o=document.createElement("div");o.className="ksb-region ksb-region-hidden",o.append(rs(l("隐藏区 · 拖到下方启用")));for(let i of s.widgetConfig.orderHidden)o.append(as(i));e.insertBefore(o,t),t.append(rs(l("展开区 · 展开时显示"))),n.append(rs(l("固定区 · 始终显示")))}for(let o of s.widgetConfig.orderFull)t.append(as(o));for(let o of s.widgetConfig.orderMini)n.append(as(o))}function io(){let e=document.getElementById("ksb-widget");if(e){Bl(e),jl(),ao(),J(),pt(),Ge(s.lastWallet);for(let t of["5h"])s.lastQuotaPct[t]!=null&&zt(t,s.lastQuotaPct[t]),mt(t,s.quotaResetAt[t]);Vt(),Gt(),Jt(),es(),L.disableCacheHint||dn()}}function gn(e,{persist:t=!1,migrated:n=!1}={}){let o=s.widgetConfig,i=we(L.resolveConfig?L.resolveConfig(e):e),a=JSON.stringify(o)!==JSON.stringify(i);if(!(!a&&!(t&&n))){if(a&&(s.widgetConfig=i,io(),L.onConfigChange?.(s.widgetConfig),wi()&&L.fetchQuota(),s.widgetConfig.modules.external?.show!=="hidden"&&L.fetchExternalProviders()),t&&L.persistConfig)L.persistConfig(o,s.widgetConfig,{migrated:n});else if(t)try{z.storage.local.set({[ls]:s.widgetConfig}).catch(()=>{})}catch{}}}async function $a(){if(!L.isDisposed())try{let e=L.configRevision?.(),t=await z.storage.local.get(ls);if(L.isDisposed()||e!==L.configRevision?.())return;let n=t[ls],o=Number(n?.version),i=!!n&&(!Number.isFinite(o)||o<6);gn(n,{persist:i,migrated:i})}catch(e){console.warn("[Kimi Status] 读取面板配置失败",e)}}function Wl(){let e=document.createElement("div");e.id="ksb-widget",e.setAttribute("role","region"),e.setAttribute("aria-label","Monitor"),e.tabIndex=0,e.addEventListener("keydown",n=>{Y(n)&&n.target===e&&!q&&!s.quotaAuthRequired&&(n.key==="Enter"||n.key===" ")&&(n.preventDefault(),Na(),e.querySelector(".ksb-module-badge")?.focus?.())}),e.addEventListener("click",Kl),e.addEventListener("keydown",n=>{Y(n)&&s.quotaAuthRequired&&(n.key==="Enter"||n.key===" ")&&(n.preventDefault(),L.beginOAuth())}),e.innerHTML=`
    <div class="ksb-auth-banner" id="ksb-auth-banner" hidden><span class="ksb-auth-banner-text" id="ksb-auth-banner-text">点击完成 Kimi 授权</span><small>授权后显示额度与预警</small></div>
    <div class="ksb-region ksb-region-full"></div>
    <div class="ksb-region ksb-region-mini"></div>
    <div class="ksb-edit-menu" id="ksb-edit-menu" role="menu" aria-label="${l("模块设置")}" hidden></div>
  `,e.querySelector(".ksb-region-mini").addEventListener("click",n=>{n.stopPropagation(),!(!Y(n)||q||s.quotaAuthRequired)&&(Yl(),s.widgetConfig.orderMini.includes("pet")&&ba())}),e.querySelector("#ksb-edit-menu").addEventListener("click",n=>{if(n.stopPropagation(),!Y(n))return;let o=n.target.closest(".ksb-menu-opt");o?.dataset.kind&&Ce&&Xl(Ce,o.dataset.kind,o.dataset.value)});let t=e.querySelector("#ksb-edit-menu");return t.addEventListener("keydown",n=>{if(n.key==="Escape"){n.preventDefault(),n.stopPropagation(),Mt({restoreFocus:!0}),Ce=null;return}Ma(n,t)}),e.addEventListener("pointerdown",Vl),e.addEventListener("pointerup",hn),e.addEventListener("pointercancel",hn),e.addEventListener("pointermove",n=>{Ct&&Math.hypot(n.clientX-Ct.x,n.clientY-Ct.y)>8&&hn()}),e}function Kl(e){if(Y(e)){if(bn){bn=!1;return}if(s.quotaAuthRequired){L.beginOAuth();return}q&&!e.target.closest(".ksb-module")&&!e.target.closest(".ksb-edit-menu")&&ds()}}function jl(){let e=n=>document.getElementById(n),t=e("ksb-widget");s.els={widget:t,statusDot:e("ksb-status-dot"),headerStat:e("ksb-header-stat"),headerStatLabel:e("ksb-header-stat-label"),headerStatValue:e("ksb-header-stat-value"),headerStatText:e("ksb-header-stat-text"),headerRefresh:e("ksb-header-stat-refresh"),authBanner:e("ksb-auth-banner"),authBannerText:e("ksb-auth-banner-text"),regionFull:t?.querySelector(".ksb-region-full"),regionMini:t?.querySelector(".ksb-region-mini"),editMenu:e("ksb-edit-menu"),inputTokens:e("ksb-input-tokens"),outputTokens:e("ksb-output-tokens"),cachePct:e("ksb-cache-pct"),speedVal:e("ksb-speed-val"),durationSub:e("ksb-duration-sub"),durationWord:e("ksb-duration-word"),durationVal:e("ksb-duration-val"),durationLabel:e("ksb-duration-label"),durationValue:e("ksb-duration-value"),agentStatus:e("ksb-agent-status"),chartLabel:e("ksb-chart-label"),chartTotal:e("ksb-chart-total"),chartHitFull:e("ksb-chart-hit-full"),chartHitShort:e("ksb-chart-hit-short"),chartBars:e("ksb-chart-bars"),agentsList:e("ksb-agents-list"),externalList:e("ksb-external-list"),externalTitle:e("ksb-external-title"),externalValue:e("ksb-external-value"),externalSub:e("ksb-external-sub"),cliLock:e("ksb-cli-lock"),petCanvas:e("ksb-pet-canvas"),petStatus:e("ksb-pet-status"),petStatusText:e("ksb-pet-status-text"),petClock:e("ksb-pet-clock"),petClockNum:e("ksb-pet-clock-num"),petAmpm:e("ksb-pet-ampm"),petLabel:e("ksb-pet-label"),petTotal:e("ksb-pet-total"),petTotalText:e("ksb-pet-total-text"),petRefresh:e("ksb-pet-stat-refresh"),sparks:{input:e("ksb-input-spark"),output:e("ksb-output-spark"),cache:e("ksb-cache-spark"),speed:e("ksb-speed-spark"),duration:e("ksb-duration-spark")},quota:{"5h":{fill:e("ksb-5h-fill"),pace:e("ksb-5h-pace"),pct:e("ksb-5h-pct"),reset:e("ksb-5h-reset")},month:{label:e("ksb-month-label"),fill:e("ksb-month-fill"),pace:e("ksb-month-pace"),pct:e("ksb-month-pct"),reset:e("ksb-month-reset")}}}}function Da(e){if(!e)return!1;let t=document.getElementById("ksb-widget");return t?t.parentElement!==e&&e.appendChild(t):(t=Wl(),e.appendChild(t)),io(),Oo.observe(t),!0}function cs(e){s.els?.widget&&(s.els.widget.title=e||"")}function zl(){try{return j.getItem(_a)==="1"}catch{return!1}}function ao(){let e=s.els?.widget;if(!e)return;let t=s.widgetConfig.orderMini.length>0;e.classList.toggle("ksb-mini",t&&zl()),X(),L.onModeChange?.()}function Yl(){let e=s.els?.widget;if(!e||s.widgetConfig.orderMini.length===0)return;let t=!e.classList.contains("ksb-mini");try{j.setItem(_a,t?"1":"0")}catch{}ao(),cs(t?l("Mini 模式：点击下方区域展开"):l("Kimi Status 已连接"))}function Vl(e){Y(e)&&(q||s.quotaAuthRequired||e.button!==0||e.target.closest(".ksb-edit-menu")||(hn(),Ct={x:e.clientX,y:e.clientY},mn=setTimeout(()=>{mn=null,Ct=null,bn=!0,Na()},500)))}function hn(){mn&&clearTimeout(mn),mn=null,Ct=null}function Na(){if(!s.els?.widget)return;q=!0;let e=s.els.widget;e.classList.add("ksb-editing"),io(),setTimeout(()=>{try{e.scrollIntoView({block:"nearest"})}catch{}},0),cs(l("编辑模式：拖拽模块排序，点 ≡ 配置，Esc 或点空白处完成")),document.addEventListener("pointerdown",fs,!0),document.addEventListener("keydown",ps)}function ds({restoreFocus:e=!1}={}){q=!1,bn=!1,oo(),Ce=null,Mt(),s.els?.widget?.classList.remove("ksb-editing"),io(),e&&s.els?.widget?.focus?.(),cs(""),document.removeEventListener("pointerdown",fs,!0),document.removeEventListener("keydown",ps)}function Ia(){return q}function fs(e){s.els?.widget?.contains(e.target)||ds()}function ps(e){e.key==="Escape"&&(e.preventDefault(),ds({restoreFocus:!0}))}function le(e,t,n){return`<div class="ksb-menu-opts">${t.map(([i,a])=>no(e,i,a,String(n)===String(i))).join("")}</div>`}function Gl(e){if(e==="header"){let f=s.widgetConfig.modules.header;return`
      <div class="ksb-menu-label">${l("标题行")} · ${l("右侧数据")}</div>
      ${le("stat",Ho(),f.stat)}
      <div class="ksb-menu-label">${l("点击数据跳转")}</div>
      ${le("dataLink",qo(),f.dataLink)}
    `}let t=s.widgetConfig.modules[e],n=us[e],o=e==="agents"?"":`<div class="ksb-menu-label">${l(n)} · ${l("宽度")}</div>
    ${le("span",[[1,l("半宽")],[2,l("整宽")]],t.span)}`,i=e==="agents"?`<div class="ksb-menu-label">${l("显示代理")}</div>${Jl()}`:"",a=e==="external"?`<div class="ksb-menu-label">${l("显示账户")}</div>${Ql()}`:"",r=e==="usageChart"?`<div class="ksb-menu-label">${l("统计范围")}</div>${le("chartRange",[["day","24h"],["week","7d"],["month","30d"]],t.chartRange)}`:"",u=e==="speed"||e==="duration"?`<div class="ksb-menu-label">${l("耗时口径")}</div>${le("durationFormat",Ki(),t.durationFormat||"ttft")}`:"",c=e.startsWith("quota")?`<div class="ksb-menu-label">${l("匀速参照线")}</div>${le("pace",[[!0,l("显示")],[!1,l("隐藏")]],t.pace)}
      <div class="ksb-menu-label">${l("重置时间显示")}</div>${le("resetFormat",[["countdown",l("倒计时")],["absolute",l("具体时间")]],t.resetFormat||"countdown")}`:"",p=e==="pet"?`<div class="ksb-menu-label">${l("右侧数据")}</div>${le("stat",Ho(),t.stat)}
      <div class="ksb-menu-label">${l("点击小球跳转")}</div>${le("ballLink",qo(),t.ballLink||"none")}`:"",d=e==="pet"&&s.standaloneMode&&!L.disableCacheHint?`<div class="ksb-menu-label">${l("缓存提醒")}</div>${le("cacheHint",[[!0,l("开启")],[!1,l("关闭")]],t.cacheHint===!0)}`:"",m=e==="pet"&&(!s.standaloneMode||L.enableSidebarTidyMenu)?`<div class="ksb-menu-label">${l("侧栏改造（去 logo 上移）")}</div>${le("sidebarTidy",[[!0,l("开启")],[!1,l("关闭")]],s.standaloneMode?t.sidebarTidy===!0:t.sidebarTidy!==!1)}`:"";return`
    ${o}
    ${u}
    ${i}
    ${a}
    ${p}
    ${d}
    ${m}
    ${c}
    ${r}
  `}function Ql(){let e=s.widgetConfig.modules.external?.hiddenAccounts||[],t=(s.externalUnsupported||[]).map(o=>`<span class="ksb-menu-opt ksb-off" title="${R(o.reason||"")}">${R(o.id)} · ${l("不支持余额查询")}</span>`).join("");return!s.externalProviders.length&&!t?`<div class="ksb-menu-opts"><span class="ksb-menu-opt">${l("暂无已配置账户")}</span></div>`:`<div class="ksb-menu-opts">${s.externalProviders.map(o=>{let i=!e.includes(o.id),a=o.keyTail?`${R(o.name)} · ${R(o.keyTail)}`:R(o.name);return no("accountToggle",o.id,a,i)}).join("")}${t}</div>`}function Jl(){let e=s.widgetConfig.modules.agents?.hiddenAgents||[];return`<div class="ksb-menu-opts">${s.sessionAgentOrder.map(n=>{let o=!e.includes(n),i=ki(n),a=`${Ut(n)}${i?` · ${R(i)}`:""}`;return no("agentToggle",n,a,o)}).join("")}</div>`}function Fa(e,t){Mt(),Ce=e;let n=s.els?.editMenu;if(!n)return;n.setAttribute("aria-label",`${l(us[e])} · ${l("模块设置")}`),n.style.left="0px",n.style.top="0px",n.innerHTML=Gl(e),n.hidden=!1;let o=s.els.widget.querySelector(`.ksb-module[data-module="${e}"] .ksb-module-badge`);if(o){o.setAttribute("aria-expanded","true");let i=s.els.widget.getBoundingClientRect(),a=o.getBoundingClientRect(),r=a.bottom-i.top+4;if(r+n.offsetHeight>i.height){let u=a.top-i.top-n.offsetHeight-4;n.style.top=`${Math.max(4,u)}px`}else n.style.top=`${Math.min(r,Math.max(4,i.height-n.offsetHeight-4))}px`;n.style.left=`${Math.max(0,Math.min(a.left-i.left,i.width-n.offsetWidth-4))}px`}Ca(n,t)}function Mt({restoreFocus:e=!1}={}){s.els?.editMenu&&(s.els.editMenu.hidden=!0);let t=Ce&&s.els?.widget?.querySelector(`.ksb-module[data-module="${Ce}"] .ksb-module-badge`);t?.setAttribute("aria-expanded","false"),e&&t?.focus?.()}function Xl(e,t,n){let o=JSON.parse(JSON.stringify(s.widgetConfig));if(t==="dataLink")o.modules.header.dataLink=n;else if(t==="span")o.modules[e].span=Number(n)===2?2:1;else if(t==="pace")o.modules[e].pace=n==="true";else if(t==="resetFormat")o.modules[e].resetFormat=n==="absolute"?"absolute":"countdown";else if(t==="stat")o.modules[e].stat=n;else if(t==="ballLink")o.modules[e].ballLink=n;else if(t==="sidebarTidy")o.modules[e].sidebarTidy=n==="true";else if(t==="cacheHint")o.modules[e].cacheHint=n==="true";else if(t==="chartRange")o.modules[e].chartRange=n;else if(t==="durationFormat"){let i=n==="total"?"total":"ttft";o.modules.speed.durationFormat=i,o.modules.duration.durationFormat=i}else if(t==="agentToggle"){let i=Array.isArray(o.modules.agents.hiddenAgents)?[...o.modules.agents.hiddenAgents]:[],a=i.indexOf(n);a>=0?i.splice(a,1):i.push(n),o.modules.agents.hiddenAgents=i}else if(t==="accountToggle"){let i=Array.isArray(o.modules.external.hiddenAccounts)?[...o.modules.external.hiddenAccounts]:[],a=i.indexOf(n);a>=0?i.splice(a,1):i.push(n),o.modules.external.hiddenAccounts=i}if(gn(o,{persist:!0}),t==="agentToggle"||t==="accountToggle"){Fa(e,{kind:t,value:n});return}Mt({restoreFocus:!0}),Ce=null}function Zl(e,t){if(!Y(e)||!q||e.button!==0||e.target.closest(".ksb-module-badge"))return;e.preventDefault();let n=t.getBoundingClientRect();E={el:t,origLeft:n.left,origTop:n.top,grabX:e.clientX-n.left,grabY:e.clientY-n.top,startX:e.clientX,startY:e.clientY,active:!1},document.addEventListener("pointermove",Pa),document.addEventListener("pointerup",so,{once:!0}),document.addEventListener("pointercancel",so,{once:!0})}function Oa(e){return[{key:"hidden",el:s.els.widget.querySelector(".ksb-region-hidden")},{key:"full",el:s.els.regionFull},{key:"mini",el:s.els.regionMini}].filter(n=>n.el).reduce((n,o)=>{let i=o.el.getBoundingClientRect(),a=e<i.top?i.top-e:e>i.bottom?e-i.bottom:0;return!n||a<n.distance?{...o,distance:a}:n},null)}function Pa(e){if(!E)return;if(!E.active){if(Math.hypot(e.clientX-E.startX,e.clientY-E.startY)<5)return;E.active=!0,E.el.classList.add("ksb-dragging"),Mt()}E.el.style.transform=`translate(${e.clientX-E.grabX-E.origLeft}px, ${e.clientY-E.grabY-E.origTop}px)`;let t=Oa(e.clientY)?.key;t&&t!==E.zone&&(E.zone=t,E.el.classList.remove("ksb-drag-to-hidden","ksb-drag-to-full","ksb-drag-to-mini"),E.el.classList.add(`ksb-drag-to-${t}`))}function eu(e,t){let{el:n}=E,o=Oa(t)?.el;if(!o)return;let i=[...o.children].filter(a=>a!==n&&a.classList.contains("ksb-module"));for(let a=0;a<i.length;a++){let r=i[a],u=r.getBoundingClientRect();if(t<u.top-6){o.insertBefore(n,r);return}if(t>u.bottom+6)continue;if(e<u.left+u.width/2){o.insertBefore(n,r);return}let c=i[a+1];if((c?c.getBoundingClientRect().top:1/0)>u.top+u.height/2){let d=r.nextSibling;d!==n&&o.insertBefore(n,d);return}}o.appendChild(n)}function oo(){document.removeEventListener("pointermove",Pa),document.removeEventListener("pointerup",so),document.removeEventListener("pointercancel",so),E&&(E.el.style.transform="",E.el.classList.remove("ksb-dragging","ksb-drag-to-hidden","ksb-drag-to-full","ksb-drag-to-mini"),E=null)}function so(e){if(!E){oo();return}let{active:t}=E;t&&e&&eu(e.clientX,e.clientY),oo(),t&&tu()}function tu(){let e=JSON.parse(JSON.stringify(s.widgetConfig)),t=n=>[...s.els.widget.querySelectorAll(`${n} .ksb-module`)].map(o=>o.dataset.module);e.orderFull=t(".ksb-region-full"),e.orderMini=t(".ksb-region-mini"),e.orderHidden=t(".ksb-region-hidden");for(let n of e.orderFull)e.modules[n].show="full";for(let n of e.orderMini)e.modules[n].show="mini";for(let n of e.orderHidden)e.modules[n].show="hidden";gn(e,{persist:!0})}function Ha(){q=!1,bn=!1,Ce=null,is(),hn(),oo(),Mt(),document.removeEventListener("pointerdown",fs,!0),document.removeEventListener("keydown",ps),s.els?.widget?.classList.remove("ksb-editing"),s.els=null}function kn(e,t="main"){let n=e.stepId||e.uuid||"";return n?`${t}:${n}`:""}function ms(e){let t=e?.usedRatio??e?.used_ratio;if(t==null||t==="")return null;let n=Number(t);if(!Number.isFinite(n)||n<0)return null;let o=e?.resetAt??e?.reset_time??e?.resetTime;return{usedRatio:n,resetAt:o??null}}function qa(e){return ms(e?.monthTotal??e?.limit_month_total)??ms(e?.monthCode??e?.limit_month_code)}function Ua(e){return ms(e?.monthTotal??e?.limit_month_total)}var Ba=2,Wa=`kcm.daily.v${Ba}`,Ka=`kcm.daily.v${Ba-1}`,nu=90,ou=2e3,ue=null,Rt=null,bs=0;function su(e=new Date){let t=n=>String(n).padStart(2,"0");return`${e.getFullYear()}-${t(e.getMonth()+1)}-${t(e.getDate())}`}function hs(){try{return j||null}catch{return null}}function iu(e){let t={};for(let[n,o]of Object.entries(e||{})){if(!o||typeof o!="object")continue;let i=Number(o.cacheRead)||0;t[n]={input:(Number(o.input)||0)+i,output:Number(o.output)||0,cacheRead:i}}return t}function gs(){if(ue)return ue;ue={};let e=hs();if(!e)return ue;try{let t=JSON.parse(e.getItem(Wa)||"null");if(t&&typeof t=="object")return ue=t,ue}catch{}try{let t=JSON.parse(e.getItem(Ka)||"null");t&&typeof t=="object"&&(ue=iu(t),ja())}catch{ue={}}return ue}function ja(){Rt||!hs()||(Rt=setTimeout(()=>{Rt=null;let e=hs();if(e)try{e.setItem(Wa,JSON.stringify(ue||{})),e.removeItem?.(Ka)}catch{}},ou))}function za(){ue=null,bs+=1,Rt&&clearTimeout(Rt),Rt=null}function Ya(){return bs}function Va(e,t=!1){let n=Le(e);if(!P(n)&&!n.outputTokens)return;let o=gs(),i=su(),a=o[i]||(o[i]=ut());vo(a,n),t&&vo(a.sub||(a.sub=ut()),n);let r=Object.keys(o).sort();for(;r.length>nu;)delete o[r.shift()];bs+=1,ja()}function Ga(e){let t={};for(let[n,o]of Object.entries(e||{}))o&&typeof o=="object"&&(t[n]={...o});for(let[n,o]of Object.entries(gs())){if(!o||typeof o!="object")continue;let i=t[n]||ut(),a={...ut(),...i,...o,input:Math.max(Number(i.input)||0,Number(o.input)||0),output:Math.max(Number(i.output)||0,Number(o.output)||0),cacheRead:Math.max(Number(i.cacheRead)||0,Number(o.cacheRead)||0)};(i.sub||o.sub)&&(a.sub={...ut(),...i.sub||{},...o.sub||{},input:Math.max(Number(i.sub?.input)||0,Number(o.sub?.input)||0),output:Math.max(Number(i.sub?.output)||0,Number(o.sub?.output)||0),cacheRead:Math.max(Number(i.sub?.cacheRead)||0,Number(o.sub?.cacheRead)||0)}),t[n]=a}return t}function Qa(){return Object.keys(gs()).length>0}var au=1500,wn="panel",Pe=wn,xn="",Lt={},ys=()=>{},Re=0,Oe=-1,he=new Set,ru=2e3,be=new Set,lu=200,{metrics:$,sessionSamples:He,turnDurations:Ss,agentTotals:lo,sessionAgentOrder:Ts}=s,uu=30,ge=new Map,Es=0,uo=!1,ke=0,st=0,ye=null,$t="thinking";function sr(){return Pe}function Me(e){if($t=e,ke>0||Date.now()<st){N("executing");return}N(e)}function Sn(){ke=0,st=0,$t="thinking",ye&&clearTimeout(ye),ye=null}function cu(){ke+=1,st=Math.max(st,Date.now()+au),ye&&clearTimeout(ye),ye=null,N("executing")}function du(){if(ke=Math.max(0,ke-1),ke>0){N("executing");return}let e=st-Date.now();if(e<=0){st=0,N($t);return}ye&&clearTimeout(ye),ye=setTimeout(()=>{ye=null,st=0,ke===0&&N($t)},e)}function _t(e,t){let n=e.agent_id??t.agent_id??t.agentId??t.subagentId;return!!n&&n!=="main"}function nt(e,t){return e.agent_id??t.agent_id??t.agentId??t.subagentId??"main"}function Ls(e){e&&(he.delete(e),he.add(e),he.size>ru&&he.delete(he.values().next().value))}function ws(e){return!!e&&(he.has(e)||He.some(t=>kn(t,t.agentId||"main")===e))}function Ja(e){e&&(be.delete(e),be.add(e),be.size>lu&&be.delete(be.values().next().value))}function Xa(e,t,n){let o=Number(e.seq),i=e.kcmTranscript!==!0&&Number.isFinite(o),a=t.turnId?`${n}:${t.turnId}`:"";return{alreadyRecorded:a?be.has(a):i&&o<=Oe,turnKey:a,hasSeq:i,seq:o}}function Za(e,t,{skipDailyAccumulate:n=!1}={}){let o=kn(e,t);if(ws(o)){Bt(e,t)&&J();return}let i=Le(e.usage||e.token_usage);s.metrics.inputTokens+=i.inputTokens,s.metrics.outputTokens+=i.outputTokens,s.metrics.cacheReadTokens+=i.cacheReadTokens,s.metrics.cacheCreationTokens+=i.cacheCreationTokens,!n&&!s.standaloneMode&&Va(i,t!=="main"),Ti(t,e.model||e.modelAlias,i),qn(e,t),Ls(o),J()}function fu(e,t){ze(t);let n=e.model||e.modelAlias;typeof n=="string"&&n.trim()&&W(s.agentModelHint,t,n.trim())}function pu(e){let t=e.status||e.agent_status;if(t==="idle"||t==="waiting"){Me("idle");return}s.petTurnActive&&(t==="thinking"||t==="processing"||t==="running"||t==="working")&&Me("thinking")}function mu(e){if(!e||typeof e!="object")return;let t=e.payload&&typeof e.payload=="object"?e.payload:e,n=e.session_id||t.session_id;if(n&&n!==Pe)return;let o=Number(e.seq),i=e.kcmTranscript!==!0&&Number.isFinite(o);if(e.kcmReplay===!0){if(e.type==="turn.step.completed"){let a=nt(e,t);if(e.kcmReplayHistory===!0){fu(t,a);let r=kn(t,a);r&&!ws(r)?((!uo||He.length===0)&&qn(t,a),Ls(r)):r?Bt(t,a):He.length===0&&qn(t,a)}else(!i||o>Re)&&!ws(kn(t,a))&&Za(t,a,{skipDailyAccumulate:e.kcmSkipDaily===!0});i&&(Re=Math.max(Re,o))}else if(e.type==="turn.step.timing")Bt(t,nt(e,t));else if(e.type==="turn.ended"||e.type==="turn.completed"){let a=nt(e,t),r=Xa(e,t,a);r.alreadyRecorded||(a==="main"&&(r.turnKey||!uo)&&xi(t),Ja(r.turnKey)),r.hasSeq&&(Oe=Math.max(Oe,r.seq))}J();return}switch(e.type){case"turn.started":if(_t(e,t)){ze(nt(e,t));break}cn(ro(e)),Sn(),ns(),N("thinking");break;case"turn.step.started":_t(e,t)||cn(ro(e)),Me(_t(e,t)?"subagent":"thinking");break;case"turn.step.completed":{let a=nt(e,t);a==="main"&&cn(ro(e)),(!i||e.volatile===!0||o>Re)&&(Za(t,a),i&&e.volatile!==!0&&(Re=Math.max(Re,o))),Me(_t(e,t)?"subagent":"thinking");break}case"turn.step.timing":Bt(t,nt(e,t))&&J();break;case"thinking.delta":!_t(e,t)&&$t!=="thinking"&&Me("thinking");break;case"assistant.delta":!_t(e,t)&&$t!=="replying"&&Me("replying");break;case"subagent.spawned":case"subagent.started":case"subagent.suspended":{let a=t.subagentId??t.agentId;a&&(ze(String(a)),s.activeSubagents.add(String(a))),Me("subagent");break}case"subagent.completed":case"subagent.failed":{let a=t.subagentId??t.agentId;a&&s.activeSubagents.delete(String(a)),Me("thinking");break}case"tool.call.started":cu();break;case"tool.result":du();break;case"turn.ended":case"turn.completed":{let a=nt(e,t),r=Xa(e,t,a),u=Number(t.durationMs??t.duration_ms??t.duration);r.alreadyRecorded||(Ja(r.turnKey),a==="main"&&(cn(ro(e)),Number.isFinite(u)&&u>0&&Ci(u),Sn(),N("idle"),Ai(),ha())),r.hasSeq&&(Oe=Math.max(Oe,r.seq)),J();break}case"event.session.work_changed":{let a=!!(t.busy||t.main_turn_active);if(!a&&t.force===!0){Sn(),At(),Qe(),N("idle");break}if(a&&!s.petTurnActive||!a&&(s.petTurnActive||ke>0))break;Me(a?"thinking":"idle");break}case"agent.status.updated":pu(t);break;case"error":t?.code==="provider.rate_limit"&&N("ratelimit");break;default:break}}var yn=0,hu=["limit5h","limit_5h","5h","monthTotal","limit_month_total","monthCode","limit_month_code","limit7d","limit_7d"];function bu(e){let t=e.quota||{},n=e.clearWindows===!0;if(n||hu.some(o=>o in t)){let o="limit5h"in t||"limit_5h"in t||"5h"in t,i=t.limit5h||t.limit_5h||t["5h"];if(i&&typeof i=="object"){let d=i.usedRatio??i.used_ratio,m=d==null||d===""?NaN:Number(d);Number.isFinite(m)?(zt("5h",m*100),mt("5h",In(i.resetAt??i.reset_time??i.resetTime))):(n||o)&&Yt("5h")}else(n||o)&&Yt("5h");let a=Ua(t),r=a?null:qa(t),u=t.limit7d??t.limit_7d,c=u?.usedRatio??u?.used_ratio,p=c==null||c===""?NaN:Number(c);s.lastMonthQuota=a??(r?{...r,period:"code"}:Number.isFinite(p)&&p>=0?{usedRatio:p,resetAt:u.resetAt??u.reset_time??u.resetTime??null,period:"week"}:null),Vt()}if(e.extraUsage){yn=Date.now(),Ge(e.extraUsage);return}if(t.wallet===null)yn=0,Ge(null);else if("wallet"in t){let o=Date.parse(e.walletFetchedAt||"")||0;(!yn||o>yn)&&Ge(t.wallet,e.walletFetchedAt)}}var Ee=!1,gu=3,ot=0,$s={},Ds=!1,co={},Tn={},fo="",po=!1,_e=null;function Ns(e){Ee=e}function er(){Ns(!1),ot=0,_e||(s.usageHourlyCache=co,s.cliSessionSummary=Tn),s.secondaryModelName=po?fo:"",s.cliUsageConnected=!1,Fs()}function ku(e){let t=e.status;if(t==="ok"||(t==="degraded"||t==="error")&&e.partial===!0){ot=0;return}if(t==="auth"){ot=0,Ee?er():Ns(!1);return}if(t==="degraded"||t==="error"){if(!Ee)return;ot+=1,ot>=gu&&er()}}function yu(e){if(e.source==="incremental")ot=0,_e={daily:e.daily&&typeof e.daily=="object"?e.daily:{},hourly:e.hourly&&typeof e.hourly=="object"?e.hourly:{},sessions:e.sessions&&typeof e.sessions=="object"?e.sessions:{},secondaryModel:typeof e.secondaryModel=="string"?e.secondaryModel:"",connected:e.connected!==!1},Ns(!0),s.usageHourlyCache=_e.hourly,s.cliSessionSummary=_e.sessions,s.cliUsageConnected=_e.connected,s.secondaryModelName=s.cliUsageConnected?_e.secondaryModel:"";else{if(e.daily&&typeof e.daily=="object"&&($s=e.daily,Ds=e.authoritative===!0),e.hourly&&typeof e.hourly=="object"&&(co=e.hourly),e.sessions&&typeof e.sessions=="object"?Tn=e.sessions:e.sessions!==void 0&&(Tn={}),typeof e.secondaryModel=="string"&&(fo=e.secondaryModel),po=e.connected!==!1,Ee)return;s.usageHourlyCache=co,s.cliSessionSummary=Tn,s.cliUsageConnected=po,s.secondaryModelName=s.cliUsageConnected?fo:""}try{Lt={...Lt,usageDailyOk:!0}}catch{}Fs(),$.inputTokens+$.outputTokens+$.cacheReadTokens===0&&Is(Pe)&&J()}function Is(e,{agentsOnly:t=!1}={}){let n=D(s.cliSessionSummary,e);if(!n||typeof n!="object")return!1;t||($.inputTokens=Math.max(0,A(n.input)-A(n.cacheRead)),$.outputTokens=A(n.output),$.cacheReadTokens=A(n.cacheRead),$.cacheCreationTokens=0);let o=n.agents&&typeof n.agents=="object"?n.agents:{},i=Object.keys(o).sort((a,r)=>a==="main"?-1:r==="main"?1:(D(o,a)?.firstAt||0)-(D(o,r)?.firstAt||0));for(let a of i.length?i:["main"])Si(a,D(o,a)?.models);return!0}var vs=null,xs=null,As=!1,Cs=-1,Ms="";function Fs(){let e=Ee||Ds,t=e?-1:Ya(),n=En(new Date),o=Ee&&_e?_e.daily:$s;if(vs===o&&xs===s.usageHourlyCache&&As===Ee&&Cs===t&&Ms===n)return;let i=e?o:Ga(o);s.usageDailyCache=i,Object.keys(i).length>0&&(s.cliUsageConnected=!0),Gt(),Po(),Qt(),vs=o,xs=s.usageHourlyCache,As=Ee,Cs=t,Ms=n}function tr(e){let t=e?.usage;if(!t||typeof t!="object")return null;let n=Le(t);return P(n)+n.outputTokens>0?n:null}function Su(e){if(!e||e===wn)return;let t=JSON.stringify([xn,e]);for(ge.delete(t),ge.set(t,{inputTokens:$.inputTokens,outputTokens:$.outputTokens,cacheReadTokens:$.cacheReadTokens,cacheCreationTokens:$.cacheCreationTokens,lastDuration:$.lastDuration,agentStatus:$.agentStatus,petStatusSince:ia(),petTurnActive:!!s.petTurnActive,activeSubagents:[...s.activeSubagents],lastTouchAt:s.cacheHint.lastTouchAt||0,completedStepIds:[...he],completedTurnIds:[...be],lastUsageSeq:Re,lastTurnSeq:Oe,sessionSamples:He.slice(),turnDurations:Ss.slice(),agentTotals:JSON.parse(JSON.stringify(lo)),agentModels:JSON.parse(JSON.stringify(s.agentModels)),agentModelHint:{...s.agentModelHint},sessionAgentOrder:Ts.slice()});ge.size>uu;)ge.delete(ge.keys().next().value)}function ks(e,t){for(let n of Object.keys(t||{}))W(e,n,t[n])}function Tu(e){let t=JSON.stringify([xn,e]),n=ge.get(t);if(!n)return!1;ge.delete(t),ge.set(t,n),$.inputTokens=n.inputTokens,$.outputTokens=n.outputTokens,$.cacheReadTokens=n.cacheReadTokens,$.cacheCreationTokens=n.cacheCreationTokens,$.lastDuration=n.lastDuration,$.agentStatus=n.agentStatus,He.length=0,He.push(...n.sessionSamples);for(let o of He)o.stepId&&Ls(`${o.agentId||"main"}:${o.stepId}`);Ss.length=0,Ss.push(...n.turnDurations),Object.keys(lo).forEach(o=>delete lo[o]),ks(lo,n.agentTotals),Object.keys(s.agentModels).forEach(o=>delete s.agentModels[o]),ks(s.agentModels,n.agentModels),Object.keys(s.agentModelHint).forEach(o=>delete s.agentModelHint[o]),ks(s.agentModelHint,n.agentModelHint),Ts.length=0,Ts.push(...n.sessionAgentOrder),s.petTurnActive=!!n.petTurnActive,s.activeSubagents.clear();for(let o of n.activeSubagents||[])s.activeSubagents.add(o);return Es=n.petStatusSince,!0}function ro(e){let t=Date.parse(e?.timestamp||"");if(Number.isFinite(t)&&t>0)return t;let n=Number(e?.time);return Number.isFinite(n)&&n>0?n:Date.now()}function nr(e,t){if(s.metrics.inputTokens=t.inputTokens,s.metrics.outputTokens=t.outputTokens,s.metrics.cacheReadTokens=t.cacheReadTokens,s.metrics.cacheCreationTokens=t.cacheCreationTokens,!Is(e,{agentsOnly:!0})){ze("main");let n=s.agentTotals.main;n.inputTokens=t.inputTokens,n.outputTokens=t.outputTokens,n.cacheReadTokens=t.cacheReadTokens,n.cacheCreationTokens=t.cacheCreationTokens}}function wu(e){let t=typeof e.sid=="string"?e.sid:"";if(!t)return;if(t===Pe){let p=tr(e.snapshot),d=P($)+$.outputTokens+$.cacheCreationTokens===0;p&&d&&(nr(t,p),J());let m=Date.parse(e.snapshot?.updatedAt||"")||0;m&&!s.cacheHint.lastTouchAt&&os(m),e.snapshot?.busy===!1&&!s.petTurnActive&&ke===0?N("idle"):e.snapshot?.busy===!0&&!s.petTurnActive&&N("thinking"),s.widgetConfig.modules.pet?.cacheHint===!0&&dn();return}Su(Pe),Pe=t;let n=ge.get(JSON.stringify([xn,t]));Re=n?.lastUsageSeq||0,Oe=Number.isFinite(n?.lastTurnSeq)?n.lastTurnSeq:-1,he.clear();for(let p of n?.completedStepIds||[])he.add(p);be.clear();for(let p of n?.completedTurnIds||[])be.add(p);Sn(),At(),Qe(),Do(),s.activeSubagents.clear();let o=Tu(t);uo=!!(o&&He.length>0);let i=n?.lastTouchAt||0,a=Date.parse(e.snapshot?.updatedAt||"")||0;os(i||a||0),o&&s.petTurnActive&&ma(t);let r=tr(e.snapshot);r?nr(t,r):o||Is(t);let u=s.metrics.agentStatus,c=typeof e.snapshot?.busy=="boolean"?e.snapshot.busy?"thinking":"idle":o?u:"idle";e.snapshot?.busy===!1&&(s.petTurnActive||ke>0)&&(c=ie.includes(u)?u:"thinking"),e.snapshot?.busy===!0&&!s.petTurnActive&&ns(),N(c),o&&ie.includes(c)&&(aa(Es),Fe()),s.widgetConfig.modules.pet?.cacheHint===!0&&dn(),J(),Qt()}function vu(e){s.externalProviders=Array.isArray(e.providers)?e.providers:[],s.externalUnsupported=Array.isArray(e.unsupported)?e.unsupported:[],pt()}function xu(e){if(!(!e||typeof e!="object")){if(e.v!=null&&e.v!==1){console.warn("[Kimi Status] 忽略未知版本的推送消息",e);return}switch(e.type){case"quota":bu(e);break;case"event":mu(e.event);break;case"usageDaily":yu(e);break;case"usageScannerState":ku(e);break;case"account":xn=JSON.stringify([e.accountId,e.generation]),Ps(),Yi(),pt(),Fs(),J();break;case"external":vu(e);break;case"petConfig":ka(e.config);break;case"session":wu(e);break;default:break}}}function ir(e){try{xu(e)}catch(t){console.error("[Kimi Status] 推送消息处理失败",e?.type,t);try{Lt={...Lt,dispatchError:`${e?.type}: ${t?.message||t}`}}catch{}}}var vn=!1,mo=[];function ho(e){vn?ir(e):mo.push(e)}function ar(){Ps(),"__kcm"in globalThis||(ys=It("__kcm",{push(e){Pe===wn&&e?.type==="event"?ho({...e,event:{...e.event,session_id:wn}}):ho(e)}}))}function rr(){if(!vn)for(vn=!0;mo.length;)ir(mo.shift())}var Et=0,Rs=null,_s="";function or(){if(typeof document<"u"&&document.hidden===!0)return;let e=Lt||{},t=String(e.wsState||""),n=e.kapKnown===!1||t.startsWith("closed")||t==="等kap源";n&&!Et&&(Et=Date.now()),n||(Et=0);let o=Ri({dispatchError:e.dispatchError,connected:s.cliUsageConnected,usageDailyOk:e.usageDailyOk,hasAccum:Qa(),fileState:e.fileState,kapKnown:e.kapKnown,wsState:e.wsState,connectingMs:Et?Date.now()-Et:0});s.statusLevel=o;let i=document.getElementById("ksb-status-sentence");if(i&&o!=="ok"){let a=l(Mi[o]);(i!==Rs||a!==_s)&&(i.textContent=a,Rs=i,_s=a)}}var ce=null,bo=!1;function Os(){ce&&clearInterval(ce),ce=null,!bo&&(or(),ce=setInterval(or,ht.settle))}function lr(e){let t=!!e;if(t!==bo){if(bo=t,t){ce&&clearInterval(ce),ce=null;return}vn&&!ce&&Os()}}function Ps(){Et=0,Rs=null,_s="",yn=0,Sn(),At(),Qe(),he.clear(),be.clear(),ge.clear(),Re=0,Oe=-1,uo=!1,Pe=wn,Es=0,Lt={},Ee=!1,ot=0,_e=null,$s={},co={},Tn={},fo="",po=!1,Ds=s.standaloneMode,vs=null,xs=null,As=!1,Cs=-1,Ms="",s.usageDailyCache={},s.usageHourlyCache={},s.cliSessionSummary={},s.cliUsageConnected=!1,s.secondaryModelName="",s.externalProviders=[],s.externalUnsupported=[],s.lastWallet=null,s.lastWalletFetchedAt="",s.lastQuotaPct={"5h":null,month:null},s.quotaResetAt={"5h":null,month:null},s.lastMonthQuota=null,za(),Do()}function ur(){ce&&clearInterval(ce),ce=null,bo=!1,mo.length=0,vn=!1,xn="",Ps(),ys(),ys=()=>{}}function w(e){if(e==null||e===""||typeof e=="boolean")return null;let t=Number(e);return Number.isFinite(t)?t:null}function Au(e,t,n){let o=w(e?.output)||0,i=w(e?.streamMs)??w(e?.llmStreamDurationMs),a=w(e?.decodeMs),r=i!=null&&i>0?i:a!=null&&a>0?a:null,u=w(e?.firstTokenMs)??w(e?.llmFirstTokenLatencyMs),c={};return r!=null&&(c.llmStreamDurationMs=r),a!=null&&a>0&&(c.llmServerDecodeMs=a),u!=null&&u>=0&&(c.llmFirstTokenLatencyMs=u),{v:1,type:"event",sessionId:t,event:{type:"turn.step.completed",session_id:t,agent_id:e?.agent||"main",seq:n,kcmReplay:!0,kcmSkipDaily:!0,payload:{stepId:e?.stepId||"",turnId:e?.turnId||"",model:e?.model||"",usage:{inputOther:w(e?.inputOther)||0,inputCacheRead:w(e?.inputCacheRead)||0,inputCacheCreation:w(e?.inputCacheCreation)||0,output:o},llmTiming:Object.keys(c).length?c:void 0}}}}function cr(e){return{input:(w(e.inputOther)||0)+(w(e.inputCacheRead)||0)+(w(e.inputCacheCreation)||0),output:w(e.output)||0,cacheRead:w(e.inputCacheRead)||0}}function dr(e,t=!1){let n={},o={},i=e?.unit==="hour"?"hour":"day",a=Array.isArray(e?.points)?e.points:[],r=(c,p)=>{if(c.input+=p.input,c.output+=p.output,c.cacheRead+=p.cacheRead,p.sub){let d=c.sub||(c.sub={input:0,output:0,cacheRead:0});d.input+=p.sub.input,d.output+=p.sub.output,d.cacheRead+=p.sub.cacheRead}},u=(c,p,d)=>{let m=c[p]||{input:0,output:0,cacheRead:0};r(m,d),c[p]=m};for(let c of a){let p=c?.totals;if(!p)continue;let d=cr(p);c.sub&&(d.sub=cr(c.sub));let m=Cu(c.bucket,i,t);if(!m)continue;let{day:f,hour:k}=m;u(n,f,d),i==="hour"&&u(o,k,d)}return{daily:n,hourly:o}}var qs=e=>String(e).padStart(2,"0"),mr=e=>`${e.getFullYear()}-${qs(e.getMonth()+1)}-${qs(e.getDate())}`;function Cu(e,t,n){if(typeof e!="string")return null;let o=/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)?$/.exec(e);if(o&&t==="hour"==!!o[2]){let r=new Date(`${o[1]}T00:00:00Z`);if(Number.isNaN(+r)||r.toISOString().slice(0,10)!==o[1]||Number(o[2])>23)return null;if(t!=="hour"||!n)return{day:o[1],hour:`${o[1]}T${o[2]}`};e+="Z"}if(t!=="hour"||!/(?:Z|[+-]\d{2}:?\d{2})$/.test(e))return null;let i=new Date(e);if(Number.isNaN(+i))return null;let a=mr(i);return{day:a,hour:`${a}T${qs(i.getHours())}`}}function Mu(e){let t=String(e||"").trim().toUpperCase();return t==="CNY"||t==="RMB"||t==="CENTS"?"¥":t==="USD"?"$":t==="EUR"?"€":t==="GBP"?"£":e||"¥"}function fr(e,t){for(let n of Array.isArray(e)?e:[])if(t.includes(n?.label)&&w(n?.amount)!=null)return w(n.amount);return 0}function Ru(e){let t=w(e);if(t!=null)return t>=1e9&&t<1e11?Math.round(t*1e3):t>=1e11?Math.round(t):0;if(typeof e=="string"&&e.trim()){let n=Date.parse(e);if(Number.isFinite(n)&&n>0)return n}return 0}function _u(e){let t=[],n=[];for(let o of Array.isArray(e?.cards)?e.cards:[]){if(!o?.providerId)continue;if(o.status==="unsupported"||o?.status==="not_configured"){let f=o.status==="not_configured"?"未配置 API Key":Array.isArray(o?.notes)&&o.notes[0]||""||o?.errorReason||"";n.push({id:o.providerId,name:o.providerName,reason:f});continue}let i=Array.isArray(o?.records)?o.records:[],a=o.errorReason||o.staleReason||(["stale","error","not_read"].includes(o.status)?"余额尚未更新":""),r=i.filter(f=>(f?.kind==="coding_plan"||f?.kind==="windows")&&w(f.used)!=null&&w(f.limit)>0).map(f=>({label:f.windowLabel||"",pct:Math.min(100,Math.max(0,w(f.used)/w(f.limit)*100)),resetAt:Ru(f.resetAt)||""})),u=i.find(f=>(f?.kind==="api_balance"||f?.kind==="balance")&&w(f.remaining)!=null),c=u?.unit==="cents",p=u?Mu(u.unit):"",d=u?w(u.remaining):null,m=Date.parse(o?.lastSuccessfulAt||o?.observedAt||"");t.push({id:o.providerId,name:o.providerName,keyTail:o.accountTag||"",kind:u?"balance":"plan",total:d==null?0:c?d/100:d,granted:fr(o?.parts,["赠金","代金券"]),paid:fr(o?.parts,["充值","现金"]),currency:p,windows:r,plan:o.plan||"",consoleUrl:o.consoleUrl||o.officialPage||"",error:a,fetchedAt:Number.isFinite(m)&&m>0?m:0})}return{providers:t,unsupported:n}}function Eu(e){let t=e?.kimiCode,n={};for(let a of Array.isArray(t?.windows)?t.windows:[]){let r=w(a?.usedRatio);if(r==null)continue;let u={usedRatio:Math.min(1,Math.max(0,r)),resetAt:a?.resetAt||""},c=String(a?.key||"").toLowerCase();c.includes("5h")||c.includes("five")?n.limit5h=u:c.includes("week")||c.includes("7d")?n.limit7d=u:c.includes("month")&&(n[hr(c)]=u)}let o=t?.wallet,i="";if(o&&(w(o.balanceCents)!=null||typeof o.monthlyChargeLimitEnabled=="boolean"||w(o.monthlyChargeLimitCents)!=null)){let a={balanceCents:w(o.balanceCents)??0,totalCents:w(o.totalCents),currency:o.currency||"CNY"};w(o.monthlyChargeLimitCents)!=null&&(a.monthlyChargeLimitCents=w(o.monthlyChargeLimitCents)),w(o.monthlyUsedCents)!=null&&(a.monthlyUsedCents=w(o.monthlyUsedCents)),typeof o.monthlyChargeLimitEnabled=="boolean"&&(a.monthlyChargeLimitEnabled=o.monthlyChargeLimitEnabled),n.wallet=a,i=t?.observedAt||""}return{quota:n,walletFetchedAt:i}}function hr(e){return String(e||"").toLowerCase().includes("code")?"monthCode":"monthTotal"}function Lu(e){let t={};if(!["AVAILABLE","EXHAUSTED"].includes(e.quota?.state))return t;for(let[n,o]of Object.entries(e.quota?.value?.quota?.usages||{})){let i=w(o?.usedRatio);if(i==null)continue;let a=n.toLowerCase(),r=a.includes("5h")||a.includes("five")?"limit5h":a.includes("week")||a.includes("7d")?"limit7d":a.includes("month")?hr(a):n;t[r]={usedRatio:Math.min(1,Math.max(0,i)),resetAt:o.resetAt||""}}return t}var it="panel",$u=30,pr=500,Hs=e=>e==="turn.ended"||e==="turn.completed";function br(e,t,n,o=()=>!0){let i=!1,a=!1,r,u=[],c,p,d=!1,m="",f=0,k=it,T=0,v={},b={},y,M="",O={},U,G=new Map,rt=new Map,Se=(h,g={})=>t({v:1,type:h,...g}),qe=()=>!i&&!a;function _(h,g){let S=JSON.stringify(g);return rt.get(h)===S?!1:(rt.set(h,S),!0)}function I(h){let g=JSON.stringify([m,f,h]),S=G.get(g)||{events:[],busy:void 0,updatedAt:"",steps:new Set};return G.delete(g),G.set(g,S),G.size>$u&&G.delete(G.keys().next().value),S}function B(h,g,{replay:S=!1}={}){let x=S?{...h,session_id:g,seq:++T,kcmReplay:!0}:{...h,session_id:g,seq:++T};Se("event",{sessionId:g,event:x})}function Te(h,g,{replay:S=!1}={}){if(!qe())return;let x=g.busy===!1&&g.events.some(F=>Hs(F.type));for(let F of g.events)B(F,h,{replay:S});g.events.length=0,x&&B({type:"event.session.work_changed",payload:{busy:!1,force:!0}},h)}function lt(h){if(h===k)return;k=h;let g=I(h);g.steps.clear(),Se("session",{sid:h,snapshot:{busy:g.busy,updatedAt:g.updatedAt}}),Te(h,g,{replay:!0})}function go(h,g){let S=I(g);for(let x of h){if(!x?.stepId)continue;let F=JSON.stringify([x.agent||"main",x.stepId]);S.steps.has(F)||(S.steps.add(F),S.steps.size>pr&&S.steps.delete(S.steps.values().next().value),t(Au(x,g,++T)))}}async function Ue(h,g,S){let x=new AbortController,F=()=>x.abort();h.signal.addEventListener("abort",F,{once:!0});let Q=setTimeout(F,g==="quota.balances"?3e4:12e3),Z=new Promise(oe=>x.signal.addEventListener("abort",()=>oe(null),{once:!0}));try{return await Promise.race([e.core.request(g,S,{signal:x.signal}),Z])}catch(oe){return h.signal.aborted||e.log("warn",`${g} 读取失败：${oe?.message||oe}`),null}finally{clearTimeout(Q),h.signal.removeEventListener("abort",F)}}function ko({clearWindows:h=!1}={}){let g={...v,...b},S=h?{quota:g,walletFetchedAt:y,clearWindows:!0}:{quota:g,walletFetchedAt:y};(h||Object.keys(g).length)&&_("quota",S)&&Se("quota",S)}function kr(h,g){let S=h?dr(h,h.range==="24h"&&!h.timeBasis):null,x={};if(g&&(O=dr(g).daily),g||S){let F=mr(new Date),Q=S?.daily[F],Z=Q?{...O,[F]:Q}:O;_("history.daily",Z)&&Object.assign(x,{daily:Z,authoritative:!0})}S&&_("history.hourly",S.hourly)&&(x.hourly=S.hourly),Object.keys(x).length&&Se("usageDaily",{...x,connected:!0})}function yr(){clearTimeout(r),qe()&&(r=setTimeout(()=>Nt(),6e4))}function Dt(){if(!qe())return Promise.resolve(null);if(c)return c.promise;clearTimeout(r);let h=new AbortController;c=h;let g=k,S=g!==it;return h.promise=Promise.all([Ue(h,"cache.summary"),Ue(h,"cache.history",{range:"24h"}),Ue(h,"cache.history",{range:"30d"}),S?Ue(h,"cache.turns",{id:g,limit:120}):null]).then(([x,F,Q,Z])=>{if(h.signal.aborted)return null;let oe=x?.quota?.state,An=oe==="AVAILABLE"?"available":oe==="EXHAUSTED"?"exhausted":"unknown";M=x?.quota?.value?.observedAt||x?.generatedAt||M;let Ws={status:An,observedAt:M};_("status",Ws)&&Se("status",Ws);let So=!1;if(x){let To=Lu(x),Tr=!!(x.quota?.value?.quota?.usages&&typeof x.quota.value.quota.usages=="object"),wr=Object.keys(v).length>0;v=To;for(let Cn of Object.keys(To))delete b[Cn];if(Tr){for(let Cn of["limit5h","limit7d","monthTotal","monthCode"])Cn in To||delete b[Cn];So=!0}else wr&&!["AVAILABLE","EXHAUSTED"].includes(oe)&&(So=!0)}return kr(F,Q),Array.isArray(Z)&&go(Z,g),ko({clearWindows:So}),!0}).finally(()=>{c===h&&(c=void 0,d?(d=!1,Dt()):yr())}),h.promise}function Us({replace:h=!1}={}){if(!qe()||!o())return Promise.resolve(null);if(p&&!h)return p.promise;p?.abort();let g=new AbortController;return p=g,g.promise=Ue(g,"quota.balances",{refresh:!0}).then(S=>{if(g.signal.aborted)return null;let x=S?.cards;if(S?.readError||(!S||x!=null&&!Array.isArray(x)?"供应商余额查询失败":""))return ko(),null;let Q=Eu(S),Z=S.kimiCode?.status,oe=Z==="not_configured"||Array.isArray(S.kimiCode?.windows);!Z||Z==="ok"||Z==="not_configured"?(oe&&(v={}),b={...Q.quota,wallet:Q.quota.wallet??null},y=Q.walletFetchedAt||void 0):Q.quota.wallet&&(b={...b,...Q.quota},y=Q.walletFetchedAt||y),ko({clearWindows:oe});let An=_u(S);return _("external",An)&&Se("external",An),!0}).finally(()=>{p===g&&(p=void 0)}),g.promise}function Nt(){return Promise.all([Dt(),Us()])}function Bs(){c?.abort(),c=void 0,d=!1}function yo(){clearTimeout(r),u.forEach(clearTimeout),u=[],Bs(),p?.abort(),p=void 0}function Sr(h){if(i||!h||typeof h.type!="string"||h.origin?.kind==="keepalive_probe"||h.payload?.origin?.kind==="keepalive_probe")return;let g=h.session_id||k,S=I(g);if(S.updatedAt=h.timestamp||S.updatedAt,h.type==="turn.started"&&(S.busy=!0),Hs(h.type)&&(S.busy=!1),g!==k||!qe()){S.events.push(h),S.events.length>pr&&S.events.shift();return}B(h,g),Hs(h.type)&&(c?d=!0:Dt(),u.forEach(clearTimeout),u=[600,5600].map(x=>setTimeout(()=>{g===k&&Dt()},x)))}return{start(){return lt(n()||it),Nt()},refreshBalance:Us,refresh:Nt,syncSession(h=n()){return i||(h||it)===k?Promise.resolve(null):(Bs(),u.forEach(clearTimeout),u=[],lt(h||it),Dt())},setPaused(h){if(!(i||a===h))if(a=h,a)yo();else{let g=I(k);Te(k,g,{replay:g.busy===!1}),Nt()}},syncBalanceDemand(){o()||(p?.abort(),p=void 0)},resetForAccountSwitch(h=""){return i||h&&m===h?Promise.resolve(null):(yo(),m=h,f+=1,G.clear(),rt.clear(),k=it,T=0,v={},b={},y=void 0,M="",O={},Se("account",{accountId:m,generation:f}),lt(n()||it),Nt())},watchActivity(){return U??=e.events.on("activity",Sr),U},dispose(){i=!0,yo(),G.clear()}}}var Du=Symbol.for("ekdp.sidebar-tidy.v1");function gr(e){let t=!1,n=null,o=!1;return{sync(i){let a=!!i;if(a===t)return;t=a,n?.(),n=null;let r=globalThis[Du];if(typeof r?.sync!="function"){a&&!o&&(o=!0,e?.());return}n=r.sync("monitor",a)},dispose(){n?.(),n=null,t=!1}}}var at={version:6,modules:{header:{show:"hidden",span:2,stat:"balance",dataLink:"subscription"},input:{show:"full",span:1},cache:{show:"full",span:1},output:{show:"full",span:1},speed:{show:"full",span:1,durationFormat:"ttft"},duration:{show:"hidden",span:2,durationFormat:"ttft"},quota5h:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},quotaMonth:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},usageChart:{show:"hidden",span:2,chartRange:"week"},pet:{show:"mini",span:2,stat:"daily",sidebarTidy:!1,ballLink:"subscription"},agents:{show:"hidden",span:2,hiddenAgents:[]},external:{show:"full",span:2,hiddenAccounts:[]}},orderFull:["external","output","cache","input","speed"],orderMini:["pet","quota5h","quotaMonth"],orderHidden:["header","duration","agents","usageChart"]};async function Cd(e){let t=!1,n,o=!1,i=document.hasFocus?.()!==!1,a=!1,r="",u=0,c=[],p=()=>t,d=b=>{b&&c.push(b)},m=(b,y,M)=>{b.addEventListener?.(y,M),d(()=>b.removeEventListener?.(y,M))};if(e.onDispose(()=>{if(!t){t=!0;for(let b of c.reverse())try{typeof b=="function"?b():b.dispose?.()}catch(y){e.log("warn",`面板释放失败：${y?.message||y}`)}}}),d(si),di(e),d(pi),await oi(e,p),t)return{status:"disposed"};let f=document.createElement("style");f.dataset.ekdpMonitor="",f.textContent=`/* ===== 宿主页面微调 ===== */
/* 侧栏底部设置区：顶部分隔线与面板边缘重复，隐藏；
   上间距由面板的 12px 下外边距提供，这里去掉上内边距、保留下内边距 12px，
   使「设置」上下间距相等（12/12），面板下边缘随之下移与之对齐 */
aside.side .side-footer {
  border-top: none;
  padding: 0 12px 12px;
}

/* 侧栏折叠阴影修正：面板插在会话列表与 .side-footer 之间后，滚动视口的
   下边缘上移到面板顶，但原生的底部折叠阴影是 .side-footer::before（钉在
   footer 上方），会错位到面板下面。面板在场时隐藏 footer 阴影，并把同款
   渐变阴影挂到折叠处（会话列表底缘，与顶部阴影同宽、同探入方式）；显隐
   仍由原生的 .side-footer--shadowed 类驱动（:has() 随类名切换动态生效）。
   面板被移除时本组规则自动失效，恢复原样。
   锚点与几何按两种挂载结构分别处理：
   - 桌面补丁是 .col > host > widget（panel-app.js 建 host）：host 全宽且
     紧贴列表底缘，阴影下缘即 host 顶缘；
   - Web 扩展是 .col > widget（widget-structure.js ensureWidget 直插）：
     widget 带 --ksb-panel-inset 外边距，阴影按同值补偿——横向贯穿整列、
     下缘上移到列表底缘，外边距区域保持为空。 */
aside.side > .col:has(> :is(#ksb-panel-host, #ksb-widget)) .side-footer::before {
  opacity: 0;
}

aside.side > .col > :is(#ksb-panel-host, #ksb-widget) {
  position: relative;
}

aside.side > .col > :is(#ksb-panel-host, #ksb-widget)::before {
  content: "";
  position: absolute;
  height: var(--p-sidebar-seam-h, 13px);
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--duration-base, 150ms) var(--ease-out, ease-out);
  transition-duration: var(--duration-slow, 300ms);
  background:
    linear-gradient(to top, color-mix(in srgb, var(--color-text, #000) 1.5%, transparent), transparent 35%),
    linear-gradient(to top, color-mix(in srgb, var(--color-text, #000) 1%, transparent), transparent 65%),
    linear-gradient(to top, color-mix(in srgb, var(--color-text, #000) 0.75%, transparent), transparent);
}

/* 桌面补丁：host 全宽、紧贴列表底缘，阴影下缘即折叠处 */
aside.side > .col > #ksb-panel-host::before {
  left: 0;
  right: 0;
  bottom: 100%;
}

/* Web 扩展：补偿面板外边距——横向贯穿整列，下缘移至列表底缘 */
aside.side > .col > #ksb-widget::before {
  left: calc(-1 * var(--ksb-panel-inset, 12px));
  right: calc(-1 * var(--ksb-panel-inset, 12px));
  bottom: calc(100% + var(--ksb-panel-inset, 12px));
}

aside.side > .col:has(> .side-footer--shadowed) > :is(#ksb-panel-host, #ksb-widget)::before {
  opacity: 1;
}

/* ===== Kimi Web Status Widget =====
 * 视觉值对齐 Kimi 设计 token：
 * labels / fills / separator / status(kimiBlue, positiveGreen, orange, danger)
 * 字阶用 webUI 的 c2(10) / c1(12) / b2(14)，数字用等宽字体 + tabular-nums。
 */

#ksb-widget {
  --ksb-text: rgba(0, 0, 0, 0.9);
  --ksb-text-secondary: rgba(0, 0, 0, 0.6);
  --ksb-text-tertiary: rgba(0, 0, 0, 0.45);
  --ksb-text-quaternary: rgba(0, 0, 0, 0.3);
  --ksb-fill-1: rgba(0, 0, 0, 0.03);
  --ksb-fill-2: rgba(0, 0, 0, 0.05);
  --ksb-fill-2-hover: rgba(0, 0, 0, 0.079);
  --ksb-surface: #ffffff;
  --ksb-border: rgba(0, 0, 0, 0.13);
  --ksb-accent: #1783ff;
  --ksb-accent-hover: rgba(22, 127, 247, 1);
  --ksb-accent-bg: rgba(23, 131, 255, 0.1);
  --ksb-green: #16c456;
  --ksb-orange: #ff9500;
  --ksb-danger: #ff3849;
  /* 数值等宽字体：优先复用宿主页面已加载的 JetBrains Mono，系统 mono 兜底 */
  --ksb-mono: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  /* 面板相对侧栏列的内缩距离；底部折叠阴影按同值补偿几何（见文件顶部阴影规则） */
  --ksb-panel-inset: 12px;

  position: relative;
  margin: var(--ksb-panel-inset);
  padding: 12px;
  /* 规范卡片圆角：--radius-lg */
  border-radius: 12px;
  background: var(--ksb-fill-1);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ksb-text-secondary);
  user-select: none;
  -webkit-user-select: none;
  flex-shrink: 0;
  container-type: inline-size;
  transition:
    background-color 150ms ease,
    padding 250ms cubic-bezier(0.23, 1, 0.32, 1);
}

/* 使用原版暗色色板，但由 Kimi Web 自身的主题设置决定是否启用。 */
html[data-color-scheme="dark"] #ksb-widget {
  --ksb-text: rgba(255, 255, 255, 0.84);
  --ksb-text-secondary: rgba(255, 255, 255, 0.56);
  --ksb-text-tertiary: rgba(255, 255, 255, 0.42);
  --ksb-text-quaternary: rgba(255, 255, 255, 0.26);
  --ksb-fill-1: rgba(255, 255, 255, 0.05);
  --ksb-fill-2: rgba(255, 255, 255, 0.1);
  --ksb-fill-2-hover: rgba(255, 255, 255, 0.145);
  --ksb-surface: #292929;
  --ksb-border: rgba(255, 255, 255, 0.12);
  --ksb-accent: #1a88ff;
  --ksb-accent-hover: rgba(37, 142, 255, 1);
  --ksb-accent-bg: rgba(26, 136, 255, 0.1);
  --ksb-green: #16c456;
  --ksb-orange: #ff9f0a;
  --ksb-danger: #ff4756;
}

@media (prefers-color-scheme: dark) {
  html[data-color-scheme="system"] #ksb-widget,
  html:not([data-color-scheme]) #ksb-widget {
    --ksb-text: rgba(255, 255, 255, 0.84);
    --ksb-text-secondary: rgba(255, 255, 255, 0.56);
    --ksb-text-tertiary: rgba(255, 255, 255, 0.42);
    --ksb-text-quaternary: rgba(255, 255, 255, 0.26);
    --ksb-fill-1: rgba(255, 255, 255, 0.05);
    --ksb-fill-2: rgba(255, 255, 255, 0.1);
    --ksb-fill-2-hover: rgba(255, 255, 255, 0.145);
    --ksb-surface: #292929;
    --ksb-border: rgba(255, 255, 255, 0.12);
    --ksb-accent: #1a88ff;
    --ksb-accent-hover: rgba(37, 142, 255, 1);
    --ksb-accent-bg: rgba(26, 136, 255, 0.1);
    --ksb-green: #16c456;
    --ksb-orange: #ff9f0a;
    --ksb-danger: #ff4756;
  }
}

#ksb-widget * {
  box-sizing: border-box;
}

/* 数值（含单位）统一等宽字体，tabular-nums 保留以对齐全角数字场景 */
.ksb-reset,
.ksb-quota-pct,
.ksb-stat-value,
.ksb-stat-sub,
.ksb-chart-total,
.ksb-pet-total {
  font-family: var(--ksb-mono);
}

/* --- 待授权：整张卡片是可点按钮 --- */
#ksb-widget.ksb-auth-required {
  cursor: pointer;
}

#ksb-widget.ksb-auth-required:hover {
  background: var(--ksb-fill-2);
}

/* 规范 focus ring：3px soft + 1px accent，替代 outline */
#ksb-widget.ksb-auth-required:focus-visible {
  outline: none;
  box-shadow:
    0 0 0 3px var(--ksb-accent-bg),
    0 0 0 1px var(--ksb-accent);
}

/* --- 标题行（整宽模块的内容）：状态点 + 名称 + 余额 --- */
.ksb-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

/* 标题与状态允许先让位：药丸右边距是死的，空间不够时标题/状态先压缩，
   再由下面的容器查询把「Kimi Code」整个缩成「Kimi」 */
.ksb-title {
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ksb-text-quaternary);
  cursor: pointer;
  white-space: nowrap;
  transition: color 150ms ease;
  flex-shrink: 1;
  min-width: 0;
  overflow: hidden;
}

html[data-color-scheme="dark"] #ksb-widget .ksb-title {
  color: var(--ksb-text-tertiary);
}

@media (prefers-color-scheme: dark) {
  html[data-color-scheme="system"] #ksb-widget .ksb-title,
  html:not([data-color-scheme]) #ksb-widget .ksb-title {
    color: var(--ksb-text-tertiary);
  }
}

.ksb-title:hover {
  color: var(--ksb-text-secondary);
}

.ksb-title-brief {
  display: none;
}

/* 宽度不足时标题缩为 Kimi，倒计时依次降级为单单位、隐藏 */
@container (max-width: 170px) {
  .ksb-title-long { display: none; }
  .ksb-title-brief { display: inline; }
}

.ksb-reset-short {
  display: none;
}

/* 重置时间整段降级，断点按 quota 模块自身宽度（命名容器 ksb-quota，见 .ksb-quota-group）。
   「周四17:45」比倒计时（3d5h）宽，挂 .ksb-abs 时更早降级 */
@container ksb-quota (max-width: 88px) {
  .ksb-reset-full { display: none; }
  .ksb-reset-short { display: inline; }
}

@container ksb-quota (max-width: 106px) {
  .ksb-reset.ksb-abs .ksb-reset-full { display: none; }
  .ksb-reset.ksb-abs .ksb-reset-short { display: inline; }
}

@container ksb-quota (max-width: 70px) {
  .ksb-reset { display: none; }
}

/* 面板过窄时隐藏宠物右侧的标签文字，只留数据（阈值 150px，勿过早隐藏） */
@container (max-width: 150px) {
  #ksb-pet-label { display: none; }
}

/* 标题行右侧药丸：右边距固定（margin-left:auto 把它顶到行尾），数额越长药丸
   越往左生长，绝不越出右边距；行内空间不够时先让字段名让位（见下方容器查询与
   .ksb-title 的 flex-shrink），再由容器查询把「Kimi Code」缩成「Kimi」 */
.ksb-header-stat {
  margin-left: auto;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 100px;
  background: var(--ksb-fill-2);
  white-space: nowrap;
  transition: background-color 150ms ease;
}

/* 配了「点击数据跳转」目标时整颗药丸可点（与宠物小球同一套语义） */
.ksb-header-stat[data-link] {
  cursor: pointer;
}

.ksb-header-stat[data-link]:hover {
  background: var(--ksb-fill-2-hover);
}

/* 字段名：药丸里的弱化文字。宽度不够时**第一个让位**——① 面板窄到 220px 以下整体隐藏；
   ② 极窄的行内挤压下它自己先被压没（数额 flex-shrink:0，一步不让）。
   名称也进悬停提示，所以隐藏后信息不丢。 */
.ksb-header-stat-label {
  font-size: 10px;
  color: var(--ksb-text-quaternary);
  flex: 0 100 auto;
  min-width: 0;
  overflow: hidden;
}

@container (max-width: 220px) {
  .ksb-header-stat-label { display: none; }
}

.ksb-header-stat-value {
  font-family: var(--ksb-mono);
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--ksb-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

/* 手动刷新小图标：无边框无底色，在数字左侧、与数字垂直居中对齐；
   字号跟着所在容器走（标题行 10px、宠物标签 10px，用 em 缩放） */
.ksb-stat-refresh {
  appearance: none;
  -webkit-appearance: none;
  border: none;
  background: none;
  padding: 0;
  margin: 0;
  font-size: 0.85em;
  line-height: 1;
  color: var(--ksb-text-quaternary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 150ms ease;
}

/* hidden 属性必须压过上面的 display: inline-flex——否则浏览器默认的
   [hidden]{display:none} 被覆盖，非余额口径时图标也一直显形（真实踩过） */
.ksb-stat-refresh[hidden] {
  display: none;
}

/* 宠物模块：刷新图标与左上角的字段名同字号、贴在名字右边（不占大数字的视觉重心） */
.ksb-pet-label-row {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
}

.ksb-stat-refresh:hover {
  color: var(--ksb-accent);
}

.ksb-stat-refresh .ksb-stat-refresh-icon {
  width: 1em;
  height: 1em;
  display: block;
}

.ksb-stat-refresh.spinning {
  animation: ksb-spin 900ms linear infinite;
}

@keyframes ksb-spin {
  to { transform: rotate(360deg); }
}

.ksb-agent-status {
  font-size: 10px;
  color: var(--ksb-text-tertiary);
  white-space: nowrap;
}

.ksb-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}

/* 灯点外观：类名来自 metrics 的 statusAppearance（与宠物球共用同一份映射，
   标题行是宠物模块的精简版——两边永远同色同义） */
.ksb-status-dot.ksb-dot-idle { background: var(--ksb-text-quaternary); }
.ksb-status-dot.ksb-dot-work {
  background: var(--ksb-accent);
  animation: ksb-pulse 1.2s ease-in-out infinite;
}
.ksb-status-dot.ksb-dot-off { background: var(--ksb-danger); }
.ksb-status-dot.ksb-dot-warn { background: var(--ksb-orange); }
.ksb-status-dot.ksb-dot-sub { background: var(--ksb-green); }

@keyframes ksb-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.8); }
}

/* --- 模块区域：上（仅完整）下（迷你沉底）两个两列等宽网格 --- */
.ksb-region {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px 12px;
}

.ksb-region:empty {
  display: none;
}

.ksb-region-full {
  margin-bottom: 10px;
}

/* 底部（迷你）区域整面可点切换模式，含模块间隙 */
.ksb-region-mini {
  cursor: pointer;
}

.ksb-module {
  position: relative;
  min-width: 0;
}

.ksb-module.ksb-span-2 {
  grid-column: 1 / -1;
}

/* 前一个自定义模块可能只占一格，末尾两条半宽额度始终另起一行。 */
.ksb-region-mini > [data-module="quota5h"]:not(.ksb-span-2):has(+ [data-module="quotaMonth"]:not(.ksb-span-2):last-child) {
  grid-column: 1;
}

.ksb-quota-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  /* 命名容器：重置时间的降级断点按模块自身宽度计算（widget 级断点对半宽模块过晚） */
  container: ksb-quota / inline-size;
}

.ksb-quota-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.ksb-reset {
  margin-left: 4px;
  font-size: 10px;
  color: var(--ksb-text-quaternary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  /* 不可压缩：宽度不足时由容器查询整段切换（full→short→隐藏），
     不做右侧逐渐裁切（与「上轮」字样的隐藏逻辑一致） */
  flex-shrink: 0;
}

.ksb-quota-pct {
  margin-left: auto;
}

/* --- 编辑模式：长按进入，模块出描边 + 角标菜单 --- */
#ksb-widget.ksb-editing .ksb-module {
  outline: 1px dashed var(--ksb-text-quaternary);
  outline-offset: 2px;
  border-radius: 4px;
  cursor: grab;
}

#ksb-widget.ksb-editing .ksb-region-mini {
  cursor: default;
}

.ksb-module.ksb-dragging {
  cursor: grabbing;
  opacity: 0.85;
  outline: 1px solid var(--ksb-accent);
  z-index: 6;
}

.ksb-module-badge {
  position: absolute;
  top: -7px;
  right: -5px;
  z-index: 5;
  display: none;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--ksb-border);
  background: var(--ksb-surface);
  color: var(--ksb-text-tertiary);
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
}

#ksb-widget.ksb-editing .ksb-module-badge {
  display: flex;
}

.ksb-module-badge:hover {
  color: var(--ksb-accent);
  border-color: var(--ksb-accent);
}

.ksb-edit-menu {
  position: absolute;
  z-index: 30;
  min-width: 132px;
  /* shrink-to-fit 会随 left 左移不断变宽（正反馈），必须封顶 */
  max-width: 190px;
  /* 模块菜单在矮面板里整块可滚，不被顶部裁掉 */
  max-height: min(62vh, 430px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--ksb-border);
  background: var(--ksb-surface);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
  font-size: 12px;
  color: var(--ksb-text-secondary);
}

.ksb-menu-label {
  margin: 4px 2px 2px;
  font-size: 10px;
  color: var(--ksb-text-quaternary);
}

.ksb-menu-label:first-child {
  margin-top: 0;
}

.ksb-menu-opts {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  /* 开关项随代理/账户数量增长（同模型 200 个子代理时 ≡ 菜单就是 200 项）：
     封顶 + 内部滚动，否则弹出层几千像素高、直接飞出面板 */
  max-height: 180px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.ksb-menu-opt {
  padding: 2px 8px;
  border-radius: 100px;
  background: var(--ksb-fill-2);
  font-size: 11px;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.ksb-menu-opt:hover {
  background: var(--ksb-fill-2-hover);
}

.ksb-menu-opt.ksb-on {
  background: var(--ksb-accent-bg);
  color: var(--ksb-accent);
}

/* 只读项：客户端里配了但面板查不到用量的供应商（未适配/没 key），列出名字与原因 */
.ksb-menu-opt.ksb-off {
  cursor: default;
  opacity: 0.6;
}

.ksb-menu-opt.ksb-off:hover {
  background: var(--ksb-fill-2);
}

/* 编辑模式分区块：灰=隐藏、蓝=展开、绿=固定；浅色底 + 色点标题 + 同色模块描边，区块之间留真实间距 */

#ksb-widget.ksb-editing .ksb-region {
  border-radius: 8px;
  padding: 6px;
  margin-bottom: 10px;
}

#ksb-widget.ksb-editing .ksb-region-mini {
  margin-bottom: 0;
}

#ksb-widget.ksb-editing .ksb-region-hidden {
  background: color-mix(in srgb, var(--ksb-text) 5%, transparent);
}

#ksb-widget.ksb-editing .ksb-region-full {
  background: color-mix(in srgb, var(--ksb-accent) 7%, transparent);
}

#ksb-widget.ksb-editing .ksb-region-mini {
  background: color-mix(in srgb, var(--ksb-green) 8%, transparent);
}

#ksb-widget.ksb-editing .ksb-region-full .ksb-module { outline-color: var(--ksb-accent); }
#ksb-widget.ksb-editing .ksb-region-mini .ksb-module { outline-color: var(--ksb-green); }
#ksb-widget.ksb-editing .ksb-region-hidden .ksb-module { outline-color: var(--ksb-text-quaternary); }

/* 区域标题：色点 + 说明文字，色点与模块描边一一对应 */
.ksb-zone-label {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 0 2px 4px;
  font-size: 10px;
  color: var(--ksb-text-tertiary);
}

.ksb-zone-label::before {
  content: '';
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  border-radius: 2px;
}

#ksb-widget.ksb-editing .ksb-region-hidden .ksb-zone-label::before { background: var(--ksb-text-quaternary); }
#ksb-widget.ksb-editing .ksb-region-full .ksb-zone-label::before { background: var(--ksb-accent); }
#ksb-widget.ksb-editing .ksb-region-mini .ksb-zone-label::before { background: var(--ksb-green); }

/* 拖动中的落点预览：进入哪个区域就变哪个区域的描边色 */
#ksb-widget.ksb-editing .ksb-module.ksb-dragging.ksb-drag-to-hidden { outline-color: var(--ksb-text-quaternary); }
#ksb-widget.ksb-editing .ksb-module.ksb-dragging.ksb-drag-to-full { outline-color: var(--ksb-accent); }
#ksb-widget.ksb-editing .ksb-module.ksb-dragging.ksb-drag-to-mini { outline-color: var(--ksb-green); }

/* 编辑模式下强制展开全部区域（即使当前是 Mini 状态） */
#ksb-widget.ksb-mini.ksb-editing .ksb-region-full,
#ksb-widget.ksb-mini.ksb-editing .ksb-auth-banner {
  max-height: 480px;
  opacity: 1;
  margin-bottom: 10px;
  pointer-events: auto;
}

#ksb-widget.ksb-mini {
  /* Mini 与完整状态内边距一致：四面 12px，切换时组件零位移 */
  padding: 12px;
}

/* --- 待授权横幅：与 CLI 提醒框同一格式（虚线描边 + 浅底 + 左对齐），红字红框警示；
   面板顶部显眼提示，整卡可点，Mini 模式也常驻 --- */
.ksb-auth-banner {
  margin: 0 0 10px;
  padding: 5px 8px;
  border: 1px dashed var(--ksb-danger);
  border-radius: 7px;
  background: var(--ksb-fill-1);
  color: var(--ksb-danger);
  font-size: 12px;
  font-weight: 500;
  text-align: left;
}

.ksb-auth-banner small {
  display: block;
  margin-top: 1px;
  font-size: 10px;
  font-weight: 400;
  opacity: 0.75;
}

/* --- Mini 模式：上部区域向下收起（授权横幅不收起，未授权时必须始终可见） ---
   overflow 只在 mini 状态启用：完整态允许宠物大摆幅动画越出模块边界不被裁 */
.ksb-region-full,
.ksb-auth-banner {
  overflow: hidden;
  transition:
    max-height 250ms cubic-bezier(0.23, 1, 0.32, 1),
    opacity 200ms ease,
    margin 250ms cubic-bezier(0.23, 1, 0.32, 1);
}

.ksb-region-full {
  overflow: visible;
}

/* 区域内容高度可变，max-height 取大于常见内容的固定值 */
.ksb-region-full { max-height: 480px; }
.ksb-auth-banner { max-height: 48px; }

#ksb-widget.ksb-mini .ksb-region-full {
  overflow: hidden;
}

#ksb-widget.ksb-mini .ksb-region-full {
  max-height: 0;
  opacity: 0;
  margin-bottom: 0;
  pointer-events: none;
}

.ksb-quota-label {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--ksb-text-tertiary);
}

.ksb-progress {
  position: relative;
  height: 3px;
  border-radius: 100px;
  background: var(--ksb-fill-2);
}

.ksb-progress-fill {
  height: 100%;
  border-radius: 100px;
  transition:
    width 300ms cubic-bezier(0.23, 1, 0.32, 1),
    background-color 200ms ease;
}

.ksb-progress-fill.ksb-low { background: var(--ksb-green); }
.ksb-progress-fill.ksb-mid { background: var(--ksb-orange); }
.ksb-progress-fill.ksb-high { background: var(--ksb-danger); }

/* 匀速参照：按窗口已流逝比例定位的竖标，上下各凸出 1px，置顶不被用量填充盖住 */
.ksb-pace {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: 0;
  border-radius: 1px;
  background: var(--ksb-text-tertiary);
  transition: left 300ms cubic-bezier(0.23, 1, 0.32, 1);
}

.ksb-quota-pct {
  min-width: 24px;
  text-align: right;
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--ksb-text-secondary);
}

.ksb-quota-pct.ksb-mid { color: var(--ksb-orange); }
.ksb-quota-pct.ksb-high { color: var(--ksb-danger); }
.ksb-quota-pct.ksb-auth-hint { color: var(--ksb-accent); }

/* --- 会话折线：整宽统计模块显示，颜色随模块语义 --- */
.ksb-spark {
  display: none;
  width: 100%;
  height: 28px;
  margin-top: 2px;
}

.ksb-module.ksb-span-2 .ksb-spark {
  display: block;
}

.ksb-spark-input { color: var(--ksb-text-tertiary); }
.ksb-spark-output { color: var(--ksb-green); }
.ksb-spark-cache { color: var(--ksb-orange); }
.ksb-spark-speed { color: var(--ksb-accent); }
.ksb-spark-duration { color: var(--ksb-text-secondary); }

.ksb-spark-line {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5px;
  stroke-linecap: round;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

/* 面积填充色由 SVG 属性里的渐变 url 提供（渐停点用 currentColor），
   这里不能再写 fill，否则 CSS 会覆盖属性、渐隐失效 */
.ksb-spark-area {
  opacity: 0.08;
}

.ksb-spark-dot {
  fill: currentColor;
}

.ksb-spark-hit {
  pointer-events: all;
}

/* 节点悬浮提示：竖线（上下渐隐，stroke 由渐变 url 提供）+ 节点圆点，默认隐藏 */
.ksb-spark-pt-line {
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
  opacity: 0;
  transition: opacity 120ms ease;
}

.ksb-spark-pt-dot {
  fill: currentColor;
  opacity: 0;
  transition: opacity 120ms ease;
}

.ksb-spark-pt:hover .ksb-spark-pt-line {
  opacity: 0.35;
}

.ksb-spark-pt:hover .ksb-spark-pt-dot {
  opacity: 1;
}

/* 整宽统计模块：标签左、数字右，同一行（与消耗量整宽一致），顶部对齐 */
.ksb-module.ksb-span-2 .ksb-stat {
  flex-direction: row;
  /* 基线对齐：右侧数值字号大（14px vs 10px），flex-start 顶对齐会因大行高显得下沉 */
  align-items: baseline;
  justify-content: space-between;
}

/* --- 消耗量图表模块：标签行 + 柱图（本日/7 日/30 日三档） --- */
.ksb-chart {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ksb-chart-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  /* 命名容器：缓存命中的全称/百分比降级按图表头行实际宽度计算，
     与 .ksb-quota-group 的 ksb-quota 同范式（实测：全称最坏需
     标签 38 + 间距 6 + 文本 75 ≈ 119px，短版需 ≈ 77px） */
  container: ksb-chart / inline-size;
}

/* 整宽：标签行与总量同行、总量右对齐，下方画柱图 */
.ksb-module.ksb-span-2 .ksb-chart {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: flex-start;
  column-gap: 6px;
}

.ksb-module.ksb-span-2 .ksb-chart-bars {
  grid-column: 1 / -1;
}

/* 半宽：与指标模块一致（标签行在上、数字在下），不画柱图；命中率紧随标签左对齐 */
.ksb-module:not(.ksb-span-2) .ksb-chart {
  gap: 1px;
}

.ksb-module:not(.ksb-span-2) .ksb-chart-bars {
  display: none;
}

/* 长期统计未连接本地 CLI：只锁定消耗量模块，其他实时指标照常工作。 */
.ksb-cli-lock {
  display: none;
  width: 100%;
  min-height: 44px;
  padding: 5px 8px;
  /* 虚线描边用主题蓝色，与待授权横幅的红色虚线同一格式 */
  border: 1px dashed var(--ksb-accent);
  border-radius: 7px;
  background: var(--ksb-fill-1);
  color: var(--ksb-accent);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.ksb-cli-lock:hover {
  background: var(--ksb-accent-bg);
}

.ksb-cli-lock span,
.ksb-cli-lock small {
  display: block;
}

.ksb-cli-lock span {
  font-size: 11px;
  font-weight: 600;
}

.ksb-cli-lock small {
  margin-top: 1px;
  color: var(--ksb-text-quaternary);
  font-size: 9px;
}

.ksb-module.ksb-cli-required .ksb-chart {
  display: none;
}

.ksb-module.ksb-cli-required .ksb-cli-lock {
  display: block;
}

.ksb-module:not(.ksb-span-2) .ksb-cli-lock {
  min-height: 0;
  padding: 3px 6px;
  border: none;
  background: transparent;
}

.ksb-module:not(.ksb-span-2) .ksb-cli-lock small {
  display: none;
}

.ksb-chart-total {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--ksb-text);
  white-space: nowrap;
}

.ksb-chart-hit {
  min-width: 0;
  font-size: 10px;
  color: var(--ksb-text-quaternary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 缓存命中渐进降级：头行宽→全称；放不下→只留百分比；极窄→整体隐藏。
   断点按图表头行实际宽度（命名容器 ksb-chart），不再按模块跨度和
   整面板宽度——实测侧栏整宽头行仅 107px，全称最坏需 124px，故默认
   布局即落短版；ellipsis 仅作最后防线，正常不触发 */
.ksb-chart-hit-short {
  display: none;
}

@container ksb-chart (max-width: 124px) {
  .ksb-chart-hit-full {
    display: none;
  }
  .ksb-chart-hit-short {
    display: inline;
  }
}

@container ksb-chart (max-width: 78px) {
  .ksb-chart-hit {
    display: none;
  }
}

/* 编辑模式下放开裁切：拖出区域边界时模块不被 region-full 的 overflow 盖住 */
#ksb-widget.ksb-editing .ksb-region-full {
  overflow: visible;
}

.ksb-chart-bars {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: 26px;
}

.ksb-chart-col {
  flex: 1;
  display: flex;
  align-items: flex-end;
  height: 100%;
  min-width: 0;
}

.ksb-chart-stack {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
}

.ksb-chart-bar {
  width: 100%;
  border-radius: 1px;
  background: var(--ksb-accent);
  opacity: 0.35;
  transition: opacity 120ms ease;
}

/* 主/子代理堆叠：主代理淡蓝在底、子代理淡绿叠上，悬停加深 */
.ksb-chart-bar.flat {
  border-radius: 0;
}

.ksb-chart-bar.sub {
  border-radius: 1px 1px 0 0;
  background: var(--ksb-green);
}

.ksb-chart-col:hover .ksb-chart-bar {
  opacity: 1;
}

/* --- 外部账户模块 --- */
.ksb-external-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

/* 一个账户 = 上行（名称 + 额度）+ 下行（各额度窗口的重置时间） */
.ksb-external-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ksb-external-reset {
  font-size: 9px;
  color: var(--ksb-text-quaternary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ksb-external-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  font-size: 10px;
  color: var(--ksb-text-tertiary);
  white-space: nowrap;
}

/* 外部账户行：名称在左、数值在右。**过窄时的降级阶梯（顺序固定，用 flex 优先级实现）**——
   ① 类型前缀（API余额 / 5小时 等）先压没：数值区整体让位优先（shrink 100），
      区内前缀又比数字先让（同样 100）；
   ② 还不够时账户名称尾部省略（shrink 1，优先级最低）；
   ③ 数字与单位一步不让（.ksb-external-amount，shrink 0 + nowrap）。
   别改成「名称数值各shrink 1」——那会按比例同时压缩，数字被挤掉（真实踩过）。 */
.ksb-external-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--ksb-text-secondary);
}

.ksb-external-value {
  font-family: var(--ksb-mono);
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  flex: 0 100 auto;
  min-width: 0;
  overflow: hidden;
}

.ksb-external-kind {
  flex: 0 100 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--ksb-text-quaternary);
}

.ksb-external-amount {
  flex: 0 0 auto;
  white-space: nowrap;
}

.ksb-external-sep {
  flex: 0 0 auto;
}

.ksb-external-value.err {
  color: var(--ksb-danger);
}

/* 面板本身就过窄时直接隐藏类型前缀（阶梯第 ① 级；行内挤压由上面的 flex 优先级兜） */
@container (max-width: 160px) {
  .ksb-external-kind {
    display: none;
  }
}

.ksb-external-empty {
  font-size: 10px;
  color: var(--ksb-text-quaternary);
}

/* 整宽显示账户列表，半宽显示首个账户的大数字形态 */
.ksb-module.ksb-span-2 .ksb-external-stat {
  display: none;
}

.ksb-module:not(.ksb-span-2) .ksb-external-full {
  display: none;
}

/* --- 子代理总览模块：一行一个代理 --- */
/* 标题行与数据行共用同一组列宽：名称列先收缩，再窄则由模块 overflow 整体裁切（遮罩式）。
   font-size 必须与数据行一致（10px），否则 ch 列宽不同导致列头错位 */
.ksb-agents {
  width: 100%;
  overflow: hidden;
}

.ksb-agents-head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 6ch 6ch 5ch;
  column-gap: 4px;
  align-items: baseline;
  margin-bottom: 3px;
  font-size: 10px;
  white-space: nowrap;
}

.ksb-agents-head .ksb-quota-label {
  grid-column: 1 / 3;
}

.ksb-agents-head .ksb-agent-metric {
  font-size: 9px;
  color: var(--ksb-text-quaternary);
}

.ksb-agents-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* 子代理表格：名称列先收缩，再窄时整体被模块边界裁切（遮罩式，不逐列处理） */
.ksb-agent-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 6ch 6ch 5ch;
  align-items: center;
  column-gap: 4px;
  font-size: 10px;
  color: var(--ksb-text-tertiary);
  white-space: nowrap;
}

.ksb-agent-metric {
  font-family: var(--ksb-mono);
  text-align: right;
  overflow: hidden;
}

/* 代理徽标：常态灰底灰字；对应代理工作时点亮（主淡蓝、子淡绿） */
.ksb-agent-badge {
  /* 「主」占一个字符宽，「子3」这类带序号的子代理章自动撑宽（同模型多实例时区分） */
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  box-sizing: border-box;
  border-radius: 7px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9px;
  color: var(--ksb-text-tertiary);
  background: var(--ksb-fill-2);
  transition: background-color 300ms ease;
}

.ksb-agent-badge.main.on {
  background: rgba(23, 131, 255, 0.16);
}

.ksb-agent-badge.sub.on {
  background: rgba(22, 196, 86, 0.18);
}

.ksb-agent-badge.sub.on {
  background: rgba(22, 196, 86, 0.18);
}

/* 名称列：深灰以便与数字区分；紧贴徽标，窄了直接被裁切（遮罩式，无省略号） */
.ksb-agent-model {
  min-width: 0;
  overflow: hidden;
  color: var(--ksb-text-secondary);
}

.ksb-stat {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.ksb-stat-label {
  font-size: 10px;
  color: var(--ksb-text-tertiary);
  white-space: nowrap;
}

.ksb-stat-value {
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--ksb-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* --- 速度标签旁的次级信息（上轮耗时） --- */
.ksb-stat-sub {
  /* 介于带圆点的宽距和缩窄后的 3px 之间的折中间距 */
  margin-left: 5px;
  color: var(--ksb-text-quaternary);
  font-variant-numeric: tabular-nums;
}

.ksb-duration-word {
  margin-right: 3px;
}

/* 宽度不足时去掉「· 上轮」字样，只留耗时数字 */
@container (max-width: 179px) {
  .ksb-duration-word {
    display: none;
  }
}

/* --- 减少动态效果偏好 --- */
@media (prefers-reduced-motion: reduce) {
  #ksb-widget {
    transition: none;
  }
  .ksb-progress-fill,
  .ksb-pace {
    transition: none;
  }
  .ksb-region-full,
  .ksb-auth-banner {
    transition: none;
  }
  .ksb-status-dot.ksb-dot-work,
  .ksb-stat-refresh.spinning {
    animation: none;
  }
  .ksb-pet-status[data-status="thinking"],
  .ksb-pet-status[data-status="replying"] {
    animation: none;
  }
  #ksb-walk .ksb-walk-spot,
  #ksb-walk .ksb-walk-bubble {
    transition: none;
    animation: none;
  }
}

/* ===== 新手引导：分步气泡（高亮目标 + 说明气泡 + 箭头） ===== */
#ksb-walk {
  --ksb-text: rgba(0, 0, 0, 0.9);
  --ksb-text-secondary: rgba(0, 0, 0, 0.6);
  --ksb-text-tertiary: rgba(0, 0, 0, 0.45);
  --ksb-text-quaternary: rgba(0, 0, 0, 0.3);
  --ksb-fill-2: rgba(0, 0, 0, 0.05);
  --ksb-surface: #ffffff;
  --ksb-border: rgba(0, 0, 0, 0.13);
  --ksb-accent: #1783ff;
  --ksb-accent-hover: rgba(22, 127, 247, 1);
  --ksb-green: #16c456;
  --ksb-danger: #ff3849;
  /* 规范 --shadow-md；暗色下覆盖为深色版本 */
  --ksb-shadow: 0 4px 12px rgba(16, 24, 40, 0.07), 0 2px 4px rgba(16, 24, 40, 0.05);

  position: fixed;
  inset: 0;
  /* 规范 --z-max；注入第三方页面需要压过宿主浮层 */
  z-index: 9999;
  /* 继承宿主页面字体，与 Kimi Web 保持一致 */
  font-family: inherit;
  font-size: 12px;
  line-height: 1.6;
  color: var(--ksb-text-secondary);
}

html[data-color-scheme="dark"] #ksb-walk {
  --ksb-text: rgba(255, 255, 255, 0.84);
  --ksb-text-secondary: rgba(255, 255, 255, 0.56);
  --ksb-text-tertiary: rgba(255, 255, 255, 0.42);
  --ksb-text-quaternary: rgba(255, 255, 255, 0.3);
  --ksb-fill-2: rgba(255, 255, 255, 0.1);
  --ksb-surface: #292929;
  --ksb-border: rgba(255, 255, 255, 0.12);
  --ksb-accent: #1a88ff;
  --ksb-accent-hover: rgba(37, 142, 255, 1);
  --ksb-green: #16c456;
  --ksb-danger: #ff4756;
  --ksb-shadow: 0 4px 12px rgba(0, 0, 0, 0.3), 0 2px 4px rgba(0, 0, 0, 0.24);
}

@media (prefers-color-scheme: dark) {
  html[data-color-scheme="system"] #ksb-walk,
  html:not([data-color-scheme]) #ksb-walk {
    --ksb-text: rgba(255, 255, 255, 0.84);
    --ksb-text-secondary: rgba(255, 255, 255, 0.56);
    --ksb-text-tertiary: rgba(255, 255, 255, 0.42);
    --ksb-text-quaternary: rgba(255, 255, 255, 0.3);
    --ksb-fill-2: rgba(255, 255, 255, 0.1);
    --ksb-surface: #292929;
    --ksb-border: rgba(255, 255, 255, 0.12);
    --ksb-accent: #1a88ff;
    --ksb-accent-hover: rgba(37, 142, 255, 1);
    --ksb-green: #16c456;
    --ksb-danger: #ff4756;
    --ksb-shadow: 0 4px 12px rgba(0, 0, 0, 0.3), 0 2px 4px rgba(0, 0, 0, 0.24);
  }
}

#ksb-walk * {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

/* 目标高亮框：巨大投影把页面其余部分压暗，自身随步骤切换平滑移动 */
#ksb-walk .ksb-walk-spot {
  position: fixed;
  border: 1.5px solid var(--ksb-accent);
  border-radius: 8px;
  box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.45);
  transition: left 200ms ease, top 200ms ease, width 200ms ease, height 200ms ease;
}

#ksb-walk .ksb-walk-bubble {
  position: fixed;
  width: 252px;
  padding: 12px 14px 10px;
  border-radius: 12px;
  border: 1px solid var(--ksb-border);
  background: var(--ksb-surface);
  box-shadow: var(--ksb-shadow);
  animation: ksb-walk-in 200ms cubic-bezier(0.23, 1, 0.32, 1);
}

@keyframes ksb-walk-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}

/* 箭头：默认在气泡左缘指向目标；气泡被挤到目标左侧时（.ksb-walk-flip）翻到右缘 */
#ksb-walk .ksb-walk-bubble::before {
  content: '';
  position: absolute;
  top: var(--ksb-walk-arrow-y, 24px);
  left: -5px;
  width: 9px;
  height: 9px;
  background: var(--ksb-surface);
  border-left: 1px solid var(--ksb-border);
  border-bottom: 1px solid var(--ksb-border);
  transform: translateY(-50%) rotate(45deg);
}

#ksb-walk .ksb-walk-bubble.ksb-walk-flip::before {
  left: auto;
  right: -5px;
  border-left: none;
  border-bottom: none;
  border-right: 1px solid var(--ksb-border);
  border-top: 1px solid var(--ksb-border);
}

#ksb-walk .ksb-walk-step {
  font-size: 10px;
  letter-spacing: 0.04em;
  color: var(--ksb-text-quaternary);
  margin-bottom: 3px;
}

#ksb-walk .ksb-walk-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ksb-text);
  margin-bottom: 4px;
}

#ksb-walk b {
  font-weight: 600;
  color: var(--ksb-text);
}

#ksb-walk .ksb-walk-hl {
  color: var(--ksb-accent);
  font-weight: 700;
}

/* 模块化三区域图例：色点与编辑模式描边颜色一一对应 */
#ksb-walk .ksb-walk-zones {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}

#ksb-walk .ksb-walk-zone {
  display: flex;
  align-items: baseline;
  gap: 6px;
  font-size: 11px;
  line-height: 1.45;
}

#ksb-walk .ksb-walk-zone i {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 3px;
  transform: translateY(1px);
}

#ksb-walk .ksb-walk-zone.z-gray i { background: var(--ksb-text-quaternary); }
#ksb-walk .ksb-walk-zone.z-blue i { background: var(--ksb-accent); }
#ksb-walk .ksb-walk-zone.z-green i { background: var(--ksb-green); }

#ksb-walk .ksb-walk-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
}

#ksb-walk .ksb-walk-skip {
  padding: 4px 6px;
  border: none;
  background: none;
  color: var(--ksb-text-tertiary);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}

#ksb-walk .ksb-walk-skip:hover {
  color: var(--ksb-text-secondary);
}

#ksb-walk .ksb-walk-next {
  padding: 5px 12px;
  border: none;
  border-radius: 7px;
  background: var(--ksb-accent);
  color: #ffffff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms ease, transform 120ms ease;
}

#ksb-walk .ksb-walk-next:hover {
  background: var(--ksb-accent-hover);
}

#ksb-walk .ksb-walk-next:active {
  transform: scale(0.97);
}
/* ===== 宠物模块：吉祥物 + 状态气泡 + 24h 消耗 ===== */
.ksb-pet {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

/* 画板自带留白：放大后以相对位移居中，避免负边距参与侧栏合成。 */
.ksb-pet-clip {
  width: 51px;
  height: 51px;
  flex-shrink: 0;
  overflow: visible;
}

.ksb-pet-canvas {
  display: block;
  width: 79px;
  height: 79px;
  position: relative;
  left: -14px;
  top: -14px;
  cursor: pointer;
  opacity: 1;
  /* 颜色瞬时切换：filter 从 none 过渡到 hue-rotate(190deg) 会经过红色，
     缓存提醒会出现「先闪红再变黄」。只保留透明度过渡。 */
  transition: opacity 180ms ease;
}

/* 动作由 Rive 命名动画控制；灰/红仅作为独立语义外观，移除后立即恢复默认蓝。 */
.ksb-pet-canvas[data-appearance="gray"] {
  opacity: 0.72;
}

.ksb-pet-canvas[data-appearance="red"] {
  opacity: 0.86;
}

/* Mini 折叠时宠物快速淡出：避免球被 region-full 的 max-height 裁切露出半张脸 */
#ksb-widget.ksb-mini .ksb-region-full .ksb-module[data-module="pet"] {
  opacity: 0;
  transition: opacity 60ms ease;
}

/* 状态行：平常灰、处理中蓝色呼吸、未连接/未授权红 */
.ksb-pet-status {
  font-size: 10px;
  white-space: nowrap;
  color: var(--ksb-text-quaternary);
  transition: color 300ms ease;
}

/* 仅两行状态（如「子代理/工作中」）时切 flex 末端对齐：
   文字块与时钟下边缘对齐、向上延伸；单行保持原有基线对齐与右对齐 */
/* 状态时钟：与上方数值同尺寸等宽字体，颜色/呼吸随状态行继承；
   间距与下行标签-数值间距一致（6px） */
.ksb-pet-clock {
  margin-left: 6px;
  font-family: var(--ksb-mono);
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

/* 半宽：时钟/计时器加到状态行上方，字号与状态文字一致（10px），
   时钟在上、状态文字在下，右对齐 */
.ksb-module:not(.ksb-span-2) .ksb-pet-status {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}

.ksb-module:not(.ksb-span-2) .ksb-pet-clock {
  order: -1;
  margin-left: 0;
  font-family: inherit;
  font-size: 10px;
  font-weight: 400;
}

/* 面板过窄（<155px）：隐藏状态文字，只留时钟/计时器，与其他降级策略一致 */
@container (max-width: 155px) {
  #ksb-pet-status-text { display: none; }
  /* 最窄时去掉 AM/PM，防止时钟被挤出边框 */
  #ksb-pet-ampm { display: none; }
}

.ksb-pet-status[data-status="thinking"],
.ksb-pet-status[data-status="executing"],
.ksb-pet-status[data-status="replying"] {
  color: var(--ksb-accent);
  animation: ksb-pet-breathe 3.2s ease-in-out infinite;
}

.ksb-pet-status[data-status="offline"],
.ksb-pet-status[data-status="unauthorized"] {
  color: var(--ksb-danger);
}

/* 限流中：黑色；子代理工作中：绿色 */
.ksb-pet-status[data-status="ratelimit"] {
  color: var(--ksb-text);
}

.ksb-pet-status[data-status="subagent"] {
  color: var(--ksb-green);
}

@keyframes ksb-pet-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.ksb-pet-stats {
  margin-left: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  text-align: right;
  flex-shrink: 1;
  min-width: 0;
}

.ksb-pet-total-row {
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 6px;
}

.ksb-pet-total {
  margin-top: 0;
  font-size: 14px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--ksb-text);
  white-space: nowrap;
}
}

/* 半宽：高度对齐普通半宽模块——球缩到 32px 左对齐，数据行隐藏，
   状态文字保留并右对齐；面板极窄时状态文字也隐藏 */
.ksb-module:not(.ksb-span-2) .ksb-pet {
  justify-content: flex-start;
}

.ksb-module:not(.ksb-span-2) .ksb-pet-clip {
  width: 37px;
  height: 37px;
}

.ksb-module:not(.ksb-span-2) .ksb-pet-canvas {
  width: 57px;
  height: 57px;
  left: -10px;
  top: -10px;
}

.ksb-module:not(.ksb-span-2) .ksb-pet-total-row {
  display: none;
}

.ksb-module:not(.ksb-span-2) .ksb-pet-stats {
  display: block;
  margin-left: auto;
}

@container (max-width: 150px) {
  .ksb-module:not(.ksb-span-2) .ksb-pet-status {
    display: none;
  }
}

/* ===== 缓存提醒（content/cache-hint.js） =====
 * 29–30 分钟进入 warn：宠物持续黄/琥珀（与警示文案同色），四槽显示缓存文案；
 * 30 分钟恢复常规外观。文字只复用宠物模块现有四槽，不弹气泡。 */
.ksb-pet-canvas.ksb-cache-hot {
  /* 不能直接过渡 filter：蓝→黄会经过红色。先褪色到灰、在灰态转色相、
     再上饱和，全程不经过红；420ms 接近一次呼吸。 */
  animation: ksb-cache-tint 360ms ease-out both;
}

@keyframes ksb-cache-tint {
  0% { filter: none; }
  12% { filter: hue-rotate(0deg) saturate(0); }
  24% { filter: hue-rotate(190deg) saturate(0); }
  100% { filter: hue-rotate(190deg) saturate(1.45) brightness(1.05); }
}

.ksb-pet-total.ksb-cache-state {
  font-size: 14px;
  letter-spacing: 0;
  font-variant-numeric: normal;
  color: var(--ksb-text);
}

.ksb-pet-total.ksb-cache-state.ksb-cache-warn {
  color: #b26a00;
  animation: ksb-cache-pulse 1.8s ease-in-out infinite;
}

.ksb-pet-status.ksb-cache-warn {
  color: #b26a00;
}

@keyframes ksb-cache-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}

@media (prefers-reduced-motion: reduce) {
  .ksb-pet-total.ksb-cache-state.ksb-cache-warn {
    animation: none;
  }
  .ksb-pet-canvas.ksb-cache-hot {
    animation: none;
    filter: hue-rotate(190deg) saturate(1.45) brightness(1.05);
  }
}

/* 缓存提醒接管时余额刷新图标只隐身、不消失，保持标签行宽度 */
.ksb-stat-refresh.ksb-cache-hide-refresh {
  visibility: hidden;
}

/* 侧栏会话列表的相对时间：25–29 分钟标黄，不用盯着面板也能看到 */
[data-session-id] .ksb-cache-idle-warn {
  color: #b26a00 !important;
}

html[data-color-scheme="dark"] [data-session-id] .ksb-cache-idle-warn {
  color: #ffb020 !important;
}

@media (prefers-color-scheme: dark) {
  html:not([data-color-scheme]) [data-session-id] .ksb-cache-idle-warn {
    color: #ffb020 !important;
  }
}

/* 深色主题下把警示橙提亮，避免 #b26a00 在深底上发闷 */
html[data-color-scheme="dark"] .ksb-pet-total.ksb-cache-state.ksb-cache-warn,
html[data-color-scheme="dark"] .ksb-pet-status.ksb-cache-warn {
  color: #ffb020;
}

@media (prefers-color-scheme: dark) {
  html:not([data-color-scheme]) .ksb-pet-total.ksb-cache-state.ksb-cache-warn,
  html:not([data-color-scheme]) .ksb-pet-status.ksb-cache-warn {
    color: #ffb020;
  }
}
/*
 * 宿主适配样式：拼接在裁剪后的上游 content.css 之后。
 *
 * 上游选择器只认扩展直插的 #ksb-widget；桌面挂载点是多包一层的
 * .ekdp-sidebar-anchor（internal/desktop 注入），此处按同形结构补齐
 * 缝隙阴影与定位，不改动上游任何规则。
 */

/* 宿主锚点容器：上游对 .col 直插节点做的定位重置在这里落在锚点上 */
aside.side > .col > .ekdp-sidebar-anchor:has(.ekdp-monitor-host),
aside.side > .col > .ekdp-sidebar-anchor:has(.ekdp-monitor-host) .ekdp-slot-sidebar {
  padding: 0;
}

/* 以下四条与上游「缝隙阴影」规则同形：第一选择器组来自上游原样，
   第二组把桌面锚点 .ekdp-sidebar-anchor:has(#ksb-widget) 纳入同一份数据位 */
aside.side > .col:has(> :is(#ksb-panel-host, #ksb-widget)) .side-footer::before,
aside.side > .col:has(#ksb-widget) .side-footer::before {
  opacity: 0;
}

aside.side > .col > :is(#ksb-panel-host, #ksb-widget),
aside.side > .col > .ekdp-sidebar-anchor:has(#ksb-widget) {
  position: relative;
}

aside.side > .col > :is(#ksb-panel-host, #ksb-widget)::before,
aside.side > .col > .ekdp-sidebar-anchor:has(#ksb-widget)::before {
  content: "";
  position: absolute;
  height: var(--p-sidebar-seam-h, 13px);
  left: 0;
  right: 0;
  bottom: 100%;
}

aside.side > .col > :is(#ksb-panel-host, #ksb-widget)::before,
aside.side > .col > .ekdp-sidebar-anchor:has(#ksb-widget)::before {
  left: 0;
  right: 0;
  bottom: 100%;
}

aside.side > .col:has(> .side-footer--shadowed) > :is(#ksb-panel-host, #ksb-widget)::before,
aside.side > .col:has(> .side-footer--shadowed) > .ekdp-sidebar-anchor:has(#ksb-widget)::before {
  opacity: 1;
}

/*
 * 外部账户点击态（原 vendor/content.css 增量）：行与半宽统计位带 data-url
 * 时可点击，悬停提亮名称。渲染层写 data-url（patch 0002）。
 */
.ksb-external-row.ksb-clickable,
.ksb-external-stat[data-url] {
  cursor: pointer;
}

.ksb-external-row.ksb-clickable:hover .ksb-external-name {
  color: var(--ksb-text);
}

.ekdp-monitor-host button.ksb-menu-opt:focus-visible,
.ekdp-monitor-host button.ksb-module-badge:focus-visible {
  outline: 2px solid var(--blue, #1783ff);
  outline-offset: 2px;
}
.ekdp-monitor-host button.ksb-menu-opt,
.ekdp-monitor-host button.ksb-module-badge { font-family: inherit; }
.ekdp-monitor-host button.ksb-menu-opt { text-align: start; color: var(--ksb-text); }
.ekdp-monitor-host button.ksb-module-badge { border: 0; }
.ekdp-monitor-host .ksb-external-value.err { white-space: normal; }
.ekdp-monitor-host .ksb-external-stale { display: block; font-size: .86em; }
.ekdp-monitor-host .ksb-pet-status[data-status="exhausted"] { color: var(--ksb-danger, #c24848); }
.ekdp-monitor-host .ksb-pet-status[data-status="unknown"] { color: var(--warning, #b47213); }
html[data-color-scheme="dark"] .ekdp-monitor-host .ksb-pet-status[data-status="unknown"] {
  color: var(--ksb-orange, #ffb020);
}
@media (prefers-color-scheme: dark) {
  html:not([data-color-scheme]) .ekdp-monitor-host .ksb-pet-status[data-status="unknown"] {
    color: var(--ksb-orange, #ffb020);
  }
}`,document.head.append(f),d(()=>f.remove()),s.standaloneMode=!0,s.widgetConfig=we(at),j.getItem("kimi-locale")&&bi();let k=gr(()=>e.log("warn","侧栏整理需要更新宿主后生效"));d(k);function T(){let b=document.hidden===!0,y=b||!i||!o;Jo(!b),Xo(i),Qo(o),X(),lr(y),zi(y),n?.setPaused(b)}let v=()=>{k.sync(s.widgetConfig.modules.pet?.sidebarTidy===!0),X();let b=s.widgetConfig.modules,y=s.els?.widget?.classList.contains("ksb-mini"),M=U=>!!(U&&U.show!=="hidden"&&(!y||U.show==="mini")),O=o&&(M(b.external)||M(b.header)&&b.header.stat==="balance"||M(b.pet)&&b.pet.stat==="balance");O!==a&&(a=O,O?n?.refreshBalance():n?.syncBalanceDemand())};Ea({isDisposed:p,manualRefresh:()=>{n?.refresh()},refreshBalance:()=>{n?.refreshBalance()},cliLockAccumulate:!0,disableCacheHint:!0,enableSidebarTidyMenu:!0,onConfigChange:v,onModeChange:v,configRevision:()=>u,resolveConfig:b=>Ot(b,at),persistConfig:(b,y,M)=>ni(b,y,at,M)}),d(Ha),sa({isDisposed:p,getSessionId:sr}),Oi({isDisposed:p,petUpdateStatus:eo,resolveAgentStatus:b=>Ei(b,r),refreshBalance:()=>{n?.refreshBalance()},onQuotaReset:()=>{n?.refresh()}}),d(Vi),ar(),d(ur),d(e.ui.mount("sidebar",b=>{if(t)return;let y=document.createElement("div");y.className="ekdp-monitor-host",b.append(y);let M=U=>{if(!U?.isTrusted||Ia())return;let G=U.target?.closest?.(".ksb-external-row[data-url], .ksb-external-stat[data-url]");G&&(U.stopPropagation(),ii(G.dataset.url))};y.addEventListener("click",M),Zo(!0),Da(y);let O;return typeof IntersectionObserver=="function"?(O=new IntersectionObserver(([U])=>{t||(o=U.isIntersecting,T(),v())}),O.observe(y)):(o=!0,T(),v()),Jo(document.hidden!==!0),Xo(i),X(),()=>{O?.disconnect(),o=!1,Zo(!1),Qo(!1),t||v(),y.removeEventListener("click",M),ga(),y.remove()}})),m(globalThis,xo,b=>{let{key:y,value:M}=b.detail||{};y!==ee&&y!==$n||($e(y,M),y===ee?(u+=1,gn(M)):ao())});try{let b=u,y=await e.storage.get(ee);if(t)return{status:"disposed"};if(b===u)if(y!=null)$e(ee,y);else if(e.storage.compareAndSet){let M=await e.storage.compareAndSet(ee,y,at);!t&&b===u&&$e(ee,M.swapped?at:M.current)}else await e.storage.set(ee,at),!t&&b===u&&$e(ee,at)}catch(b){e.log("warn",`面板布局读取失败：${b?.message||b}`)}return t?{status:"disposed"}:(await $a(),t?{status:"disposed"}:(v(),rr(),n=br(e,b=>{if(b.type==="status"||b.type==="account"){let y=b.type==="account"?"":b.status||"unknown";y!==r&&(r=y,Qe(),N(s.metrics.agentStatus))}ho(b)},()=>e.activeSessionId?.()||"panel",()=>a),d(n),d(n.watchActivity()),m(globalThis,"ekd:active-session",b=>{n.syncSession(typeof b.detail=="string"?b.detail:void 0)}),m(globalThis,"ekd:account-switched",b=>{n.resetForAccountSwitch(b.detail?.accountId||b.detail?.account?.id||"")}),m(globalThis,"ekd:official-config-changed",()=>{n.refreshBalance({replace:!0})}),m(document,"visibilitychange",T),m(globalThis,"focus",()=>{i=!0,T()}),m(globalThis,"blur",()=>{i=!1,T()}),T(),!document.hidden&&i&&o&&Os(),n.start(),{status:"active"}))}export{Cd as activate};
