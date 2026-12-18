/* KimiCode+ Monitor · 结构源自 bfjnbvf/kimi-code-monitor (MIT)，见同目录 LICENSE */

var De={};function St(e,t,n=Object.getOwnPropertyDescriptor(globalThis,e)){return n&&!n.configurable?()=>{}:(Object.defineProperty(globalThis,e,{configurable:!0,enumerable:n?.enumerable??!1,writable:!0,value:t}),()=>{let s=Object.getOwnPropertyDescriptor(globalThis,e);s?.value!==t||!s.configurable||(n?Object.defineProperty(globalThis,e,n):delete globalThis[e])})}var X="kimi-statusbar.config",on="kimi-statusbar.mini",Gn="ekdp-monitor-storage-changed";function ho(e,t){typeof CustomEvent=="function"&&globalThis.dispatchEvent?.(new CustomEvent(Gn,{detail:{key:e,value:t}}))}function Yn(e){return e!=null&&typeof e=="object"&&!Array.isArray(e)}function mo(e,t){let n=Yn(e)?e:{};return{...t,...n,modules:Object.fromEntries(Object.entries(t.modules).map(([s,a])=>[s,{...a,...n.modules?.[s]}]))}}function Vn(e,t,n){if(JSON.stringify(t)===JSON.stringify(n))return e;if(!Yn(n))return n;let s=Yn(e)?{...e}:{};for(let[a,i]of Object.entries(n))JSON.stringify(t?.[a])!==JSON.stringify(i)&&(s[a]=Vn(s[a],t?.[a],i));return s}async function bo(e,t,n,s){for(let a=0;a<5;a+=1){let i=await e.get(t),l=n(i);if(!e.compareAndSet)return await s(l),l;if((await e.compareAndSet(t,i,l)).swapped)return l}throw new Error("面板设置同时发生了变化，请重试")}var Ye=e=>typeof e=="string"&&(e.startsWith("kimi-statusbar.")||e.startsWith("kcm.")),ne=new Map,Xn,wt=new Map,Qn=new Map;async function Ge(e,t,n){let s=Xn;if(!s||!Ye(e))return;let a=(wt.get(e)||0)+1,i=wt;i.set(e,a),ve(e,t);let l=async()=>{let d=n?await bo(s.storage,e,n,c=>s.storage.set(e,c)):t;n||(t===void 0?await s.storage.delete(e):await s.storage.set(e,t)),!(wt!==i||i.get(e)!==a)&&(ve(e,d),(e===X||e===on)&&ho(e,d))},u=(Qn.get(e)||Promise.resolve()).then(l).catch(d=>{s.log("warn",`面板配置写入失败：${d?.message||d}`)});Qn.set(e,u),await u}function go(e,t,n){return Ge(X,t,s=>Vn(s??n,e,t))}function ve(e,t){Ye(e)&&(t===void 0?ne.delete(e):ne.set(e,t))}function Ui(){try{return globalThis.localStorage}catch{return null}}var B={getItem(e){let t=String(e);return t==="kimi-locale"?Wi()?.getItem(t)??null:ne.has(t)?String(ne.get(t)):null},setItem:(e,t)=>{Ge(String(e),String(t))},removeItem:e=>{Ge(String(e),void 0)},key:e=>[...ne.keys()][e]??null,get length(){return ne.size},clear:()=>{for(let e of ne.keys())Ge(e,void 0)}},Y={runtime:{getURL:e=>De[e]||e,sendMessage:async()=>{}},storage:{local:{async get(e){let t=e==null?[...ne.keys()]:Array.isArray(e)?e:[e];return Object.fromEntries(t.filter(n=>ne.has(n)).map(n=>[n,ne.get(n)]))},set:e=>Promise.all(Object.entries(e).map(([t,n])=>Ge(t,n))),remove:e=>Promise.all((Array.isArray(e)?e:[e]).map(t=>Ge(t,void 0))),clear:async()=>B.clear()}}},Zn,Jn=()=>{},Wi=()=>Zn||Ui();function ji(){let e=Object.getOwnPropertyDescriptor(globalThis,"localStorage"),t=[];if("chrome"in globalThis)return()=>{};if(t.push(St("chrome",Y)),e?.configurable&&e.writable&&e.value?.getItem){let n=e.value;Zn=n;let s={getItem:a=>Ye(String(a))?B.getItem(a):n.getItem(a),setItem:(a,i)=>Ye(String(a))?B.setItem(a,i):n.setItem(a,i),removeItem:a=>Ye(String(a))?B.removeItem(a):n.removeItem(a),key:a=>n.key(a),get length(){return n.length},clear:B.clear};t.push(St("localStorage",s,e))}return()=>t.reverse().forEach(n=>n())}async function ko(e,t){Xn=e,Jn=ji();try{let n=await e.storage.list();if(t())return;await Promise.all(n.map(async s=>{try{if(!Ye(s)){await e.storage.delete(s);return}let a=await e.storage.get(s);!t()&&!wt.has(s)&&ve(s,a)}catch{e.log("warn",`面板配置读取失败：${s}`)}}))}catch(n){e.log("warn",`面板配置读取失败：${n?.message||n}`)}}function yo(){Jn(),Jn=()=>{},Zn=void 0,Xn=void 0,Qn=new Map,wt=new Map,ne.clear()}function So(e){let t=typeof e=="string"?e.trim():"";if(!t||!/^https?:\/\//i.test(t))return!1;let n=globalThis.window?.open;return typeof n!="function"?!1:(n.call(globalThis.window,t,"_blank","noopener,noreferrer"),!0)}var Ki=!("chrome"in globalThis),To="rive/rive.wasm",vo="rive/kimi_avatar_web-PnsTWI-X.riv",wo=[80,180],le=null,Tt=null,vt=null,Ne=null,an=!1;function xo(e){return typeof e?.assets?.readText=="function"&&typeof e?.assets?.readDataURL=="function"}function Ao(){delete De[To],delete De[vo]}function zi(){if(!Ki)return null;let e=globalThis.rive;return e?.Rive&&e?.RuntimeLoader?e:null}function Co(e){Tt?.abort(),Ne=null,vt=null,an=!1,Ao(),le=e||null,Tt=typeof AbortController=="function"?new AbortController:null}function es(){if(xo(le))return vt;let e=zi();return e||vt}async function Yi(e){if(typeof URL?.createObjectURL=="function"&&typeof Blob=="function"){let t=URL.createObjectURL(new Blob([e],{type:"text/javascript"}));try{return await import(t)}catch(n){if(typeof Buffer=="function")return await import(`data:text/javascript;base64,${Buffer.from(e,"utf8").toString("base64")}`);throw n}finally{URL.revokeObjectURL(t)}}if(typeof Buffer=="function")return await import(`data:text/javascript;base64,${Buffer.from(e,"utf8").toString("base64")}`);throw new Error("当前运行环境不支持动态加载 Rive 模块")}function Gi(e,t){return new Promise(n=>{if(t?.aborted){n(!1);return}let s,a=l=>{clearTimeout(s),t?.removeEventListener?.("abort",i),n(l)},i=()=>a(!1);s=setTimeout(()=>a(!0),e),t?.addEventListener?.("abort",i,{once:!0})})}async function Vi(e,t){let n=null;for(let s=0;s<=wo.length;s+=1){if(t?.aborted||le!==e)return null;try{let[a,i,l]=await Promise.all([e.assets.readText("assets/rive/rive.js",{signal:t}),e.assets.readDataURL("assets/rive/rive.wasm","application/wasm",{signal:t}),e.assets.readDataURL("assets/rive/kimi_avatar_web-PnsTWI-X.riv","application/octet-stream",{signal:t})]);if(t?.aborted||le!==e)return null;let u=await Yi(a);if(t?.aborted||le!==e)return null;let d=u?.rive||u?.default||null;if(!d?.Rive||!d?.RuntimeLoader)throw new Error("Rive 模块缺少 Rive 或 RuntimeLoader 导出");return De[To]=i,De[vo]=l,vt=d,d}catch(a){if(n=a,t?.aborted||le!==e)return null;let i=wo[s];if(i===void 0)break;if(!await Gi(i,t)||le!==e)return null}}return!t?.aborted&&le===e&&e.log?.("warn",`吉祥物 Rive 资产按需加载失败：${n?.message||n}`),null}function Mo(){let e=es();if(e)return Promise.resolve(e);if(Ne)return Ne;let t=le;if(!xo(t))return t&&!an&&(an=!0,t.log?.("warn","当前宿主未提供 ctx.assets，吉祥物 Rive 将保持未加载状态")),Promise.resolve(null);let n=Tt?.signal,s=Vi(t,n);return Ne=s,s.then(()=>{Ne===s&&(Ne=null)}),s}function Ro(){Tt?.abort(),Tt=null,le=null,Ne=null,vt=null,an=!1,Ao()}function x(e){let t=Number(e);return Number.isFinite(t)&&t>0?Math.floor(t):0}function rn(e,t){for(let n of t)if(e?.[n]!=null)return e[n];return 0}function xe(e){let t=e&&typeof e=="object"?e:{};return{inputTokens:x(rn(t,["inputOther","input_other","input_tokens","prompt_tokens","inputTokens"])),outputTokens:x(rn(t,["output","output_tokens","completion_tokens","outputTokens"])),cacheReadTokens:x(rn(t,["inputCacheRead","input_cache_read","cache_read_input_tokens","cache_read_tokens","cacheReadTokens"])),cacheCreationTokens:x(rn(t,["inputCacheCreation","input_cache_creation","cache_creation_input_tokens","cache_creation_tokens","cacheCreationTokens"]))}}function P(e){return x(e?.inputTokens)+x(e?.cacheReadTokens)+x(e?.cacheCreationTokens)}function Ve(){return{input:0,output:0,cacheRead:0}}function ns(e,t){let n=xe(t),s=P(n);return e.input+=s,e.output+=n.outputTokens,e.cacheRead+=n.cacheReadTokens,s}function ln(e){let t=P(e);return t>0?e.cacheReadTokens/t*100:null}var Lo="__secondary__";function ue(e,t=1){if(e==null||e==="")return null;let n=Number(e);if(!Number.isFinite(n))return null;let s=Math.max(0,Math.min(6,Math.floor(Number(t)||0))),a=10**s,i=Math.max(0,Math.min(100,n));return(Math.floor(i*a+1e-6)/a).toFixed(s)}function Qe(e=new Date){let t=e instanceof Date?e:new Date(e),n=t.getFullYear(),s=String(t.getMonth()+1).padStart(2,"0"),a=String(t.getDate()).padStart(2,"0");return`${n}-${s}-${a}`}function un(e=new Date){let t=e instanceof Date?e:new Date(e);return`${Qe(t)}T${String(t.getHours()).padStart(2,"0")}`}function $o(e,t,n){let s={input:0,output:0,cacheRead:0};for(let[a,i]of Object.entries(e||{}))t&&a<t||n&&a>n||(s.input+=x(i?.input),s.output+=x(i?.output),s.cacheRead+=x(i?.cacheRead));return s.totalTokens=s.input+s.output,s.cacheHitRate=s.input>0?s.cacheRead/s.input:null,s}function Do(e,t){let n=i=>{let[l,u,d]=String(i).split("-").map(Number);return new Date(l,(u||1)-1,d||1)},s=[],a=n(t);for(let i=n(e);i<=a;i.setDate(i.getDate()+1))s.push(Qe(i));return s}function U(e){let t=x(e);return t>=1e6?`${(t/1e6).toFixed(1).replace(/\.0$/,"")}M`:t>=1e3?`${(t/1e3).toFixed(1).replace(/\.0$/,"")}k`:String(t)}function No(e,t){let n=x(e),s=Number(t);return!Number.isFinite(s)||s<100||n===0?null:Math.round(n/(s/1e3))}function Io(e,t=10,n=100){let s=0,a=0,i=0;for(let l=e.length-1;l>=0&&i<t;l-=1){let u=e[l],d=Number(u?.outMs),c=Number(u?.output);Number.isFinite(d)&&d>=n&&Number.isFinite(c)&&c>0&&(s+=c,a+=d,i+=1)}return a>0?Math.round(s/(a/1e3)):0}function Po(e){if(!e||typeof e!="object")return null;if(Number.isFinite(Number(e.balanceCents)))return Math.max(0,Number(e.balanceCents)/100);let t=String(e?.status||"").toUpperCase();if(t!=="STATUS_ACTIVE"&&t!=="STATUS_ENABLED")return 0;let n=e?.balance?.amountLeft??e?.balance?.amount;if(n==null||n==="")return null;let s=Number(n);return Number.isFinite(s)?Math.max(0,s/1e8):null}function Oo(e){return e==="offline"||e==="unauthorized"?"off":e==="ratelimit"?"warn":e==="subagent"?"sub":e==="idle"?"idle":"work"}var ts=["header","input","cache","output","speed","duration","quota5h","quotaWeek","usageChart","pet","agents","external"],Qi=["full","mini","hidden"],Ji=["day","week","month"],Eo=["daily","input","output","cache","speed","balance"],Xi=["none","console","subscription"],_o=["none","console","subscription"],Zi=["countdown","absolute"];function er(){return{version:3,modules:{header:{show:"hidden",span:2,stat:"balance",dataLink:"subscription"},input:{show:"full",span:1},cache:{show:"full",span:1},output:{show:"full",span:1},speed:{show:"full",span:1},duration:{show:"hidden",span:1},quota5h:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},quotaWeek:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},usageChart:{show:"full",span:2,chartRange:"week"},pet:{show:"mini",span:2,stat:"daily",sidebarTidy:!0,ballLink:"none",cacheHint:!1},agents:{show:"hidden",span:2,hiddenAgents:[]},external:{show:"hidden",span:1,hiddenAccounts:[]}},orderFull:["input","cache","output","speed","usageChart"],orderMini:["pet","quota5h","quotaWeek"],orderHidden:["header","duration","external","agents"]}}function cn(e){let t=er(),n=e&&typeof e=="object"?e:{},s=n.modules&&typeof n.modules=="object"?{...n.modules}:{},a=n.header&&typeof n.header=="object"?n.header:null;a&&!s.header&&(s.header={show:a.showInMini===!0?"mini":a.showInMini===!1?"full":void 0,showBalance:a.showBalance,dataLink:a.balanceLink||a.dataLink}),(!Number.isFinite(Number(n.version))||Number(n.version)<3)&&s.pet&&(s.pet={...s.pet,span:2});let i={};for(let u of ts){let d=t.modules[u],c=s[u]&&typeof s[u]=="object"?s[u]:{},p={show:Qi.includes(c.show)?c.show:d.show,span:c.span===2?2:1};c.span==null&&(p.span=d.span),u==="header"&&(p.span=2,p.stat=Eo.includes(c.stat)?c.stat:c.showBalance===!1?"daily":d.stat,p.dataLink=_o.includes(c.dataLink)?c.dataLink:_o.includes(c.balanceLink)?c.balanceLink:d.dataLink),u==="usageChart"&&(p.chartRange=Ji.includes(c.chartRange)?c.chartRange:d.chartRange),u==="pet"&&(p.stat=Eo.includes(c.stat)?c.stat:d.stat,p.sidebarTidy=typeof c.sidebarTidy=="boolean"?c.sidebarTidy:d.sidebarTidy,p.ballLink=Xi.includes(c.ballLink)?c.ballLink:d.ballLink,p.cacheHint=typeof c.cacheHint=="boolean"?c.cacheHint:d.cacheHint),u.startsWith("quota")&&(p.pace=typeof c.pace=="boolean"?c.pace:d.pace,p.resetFormat=Zi.includes(c.resetFormat)?c.resetFormat:d.resetFormat),u==="agents"&&(p.span=2,p.hiddenAgents=Array.isArray(c.hiddenAgents)?c.hiddenAgents.filter(m=>typeof m=="string"):[]),u==="external"&&(p.hiddenAccounts=Array.isArray(c.hiddenAccounts)?c.hiddenAccounts.filter(m=>typeof m=="string"):[]),i[u]=p}let l=(u,d,c)=>{let p=ts.filter(g=>i[g].show===d),m=Array.isArray(u)?[...new Set(u.filter(g=>p.includes(g)))]:[];for(let g of[...c,...ts])p.includes(g)&&!m.includes(g)&&m.push(g);return m};return{version:3,modules:i,orderFull:l(n.orderFull,"full",t.orderFull),orderMini:l(n.orderMini,"mini",t.orderMini),orderHidden:l(n.orderHidden,"hidden",t.orderHidden)}}function Ho(e){let t=Number(e?.limit);if(!Number.isFinite(t)||t<=0)return null;let n=Number(e?.used);return(Number.isFinite(n)&&n>=0?n:Math.max(0,t-(Number(e?.remaining)||0)))/t*100}function W(e){return e?.isTrusted===!0}function M(e){return String(e).replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[t])}function dn(e){return!Number.isFinite(e)||e<=0?"--":e<1e3?`${Math.round(e)}ms`:e<6e4?`${(e/1e3).toFixed(1)}s`:`${(e/6e4).toFixed(1)}m`}function Fo(e){return e>=80?"ksb-high":e>=50?"ksb-mid":"ksb-low"}var qo={idle:"空闲",thinking:"思考中",executing:"调用中",replying:"回复中",offline:"未连接",unauthorized:"未授权",ratelimit:"限流中",subagent:"子代理"},ce=["thinking","executing","replying","subagent","ratelimit"],tr="https://www.kimi.com/code/console",nr="https://www.kimi.com/membership/subscription?tab=quota";function pn(e){e==="console"?window.open(tr,"_blank","noopener,noreferrer"):e==="subscription"&&window.open(nr,"_blank","noopener,noreferrer")}function ss(e){let t=Date.parse(e||"");return Number.isFinite(t)?t:null}var sr="kimi-locale",or="kimi-statusbar.locale",fn="zh",ar={空闲:"Idle",思考中:"Thinking",调用中:"Executing",回复中:"Replying",未连接:"Offline",未授权:"Unauthorized",限流中:"Rate limited",子代理:"Subagent",标题行:"Header",输入:"Input",缓存命中:"Cache hit",输出:"Output",速度:"Speed",等待有效耗时样本:"Waiting for valid timing samples",当前会话暂无可用于计算速度的耗时样本:"No timing samples available for speed calculation in this session",最近有效步骤的加权输出速度:"Weighted output speed of recent valid steps",上轮耗时:"Last turn","5h 额度":"5h quota",本周额度:"Weekly quota",本月额度:"Monthly quota",消耗量:"Usage",宠物:"Pet",外部账户:"External accounts",刚刚:"just now","{count} 分钟前":"{count} min ago","{count} 小时前":"{count} h ago","{count} 天前":"{count} d ago",不支持余额查询:"balance N/A",在客户端里添加供应商后自动显示余额:"Add a provider in the client to show its balance","已配置 {count} 个供应商，暂不支持余额查询（见本模块设置）":"{count} provider(s) configured — balance query not supported yet (see this module settings)",上轮:"Last",本周:"Week",本月:"Month","余额 --":"Balance --",余额:"Balance",加油包余额:"Booster balance",手动刷新:"manual refresh",代理:"Agents",命中:"Hit",主:"main",子:"sub",主代理:"Main agent","…等 {count} 个":"…{count} more","24h消耗":"24h usage",今日消耗:"Today's usage","7d消耗":"7d usage","30d消耗":"30d usage",本周消耗:"This week",需连接:"Connect","需连接 CLI":"CLI required","连接本地 CLI":"Connect local CLI","开启24h、7d、30d统计":"Enable 24h/7d/30d stats","正在加载数据统计…":"Loading usage stats…","暂无历史数据，从现在开始统计":"No history yet — counting starts now","本地服务连接中，正在重试…":"Connecting to local service…","连接本地服务失败，正在自动重试":"Cannot reach local service — retrying","数据显示异常，可让 Kimi 帮忙自检":"Display error — ask Kimi to run a self-check","统计中…":"Counting…","连接中…":"Connecting…",即将重置:"Resetting soon",对话缓存:"Chat cache",即将过期:"Expiring soon",将过期:"Expiring",预估剩余:"Est. left","{n} 分钟":"{n} min",缓存提醒:"Cache reminder","没有打开的 Kimi Web 页面":"No Kimi Web page is open","{days}天{hours}小时后重置":"Resets in {days}d {hours}h","{hours}小时{minutes}分钟后重置":"Resets in {hours}h {minutes}m","{totalMin}分钟后重置":"Resets in {totalMin}m","第{n}步 · 本轮结束":"Step {n} · turn ended","第{n}步":"Step {n}","子代理 {index}":"Subagent {index}","授权启动失败：{msg}":"Authorization failed to start: {msg}","额度更新失败：{msg}":"Quota update failed: {msg}","缓存命中 {pct}":"Cache hit {pct}",周日:"Sun",周一:"Mon",周二:"Tue",周三:"Wed",周四:"Thu",周五:"Fri",周六:"Sat",获取失败:"Failed",已启用:"Enabled","在扩展弹窗中配置 API Key":"Configure API Key in the extension popup","使用 kimi-code-monitor 技能，让 Kimi 配置外部账户":"Use the kimi-code-monitor skill to let Kimi configure external accounts",API余额:"API balance",暂无已配置账户:"No accounts configured",点击重置并重新拉取数据:"Click to reset and refetch","打开 Kimi Code 控制台":"Open Kimi Code console","查看 / 充值额度":"View / top up quota",刷新余额:"Refresh balance",数据时间:"as of",快照:"snapshot",模块设置:"Module settings","隐藏区 · 拖到下方启用":"Hidden · drag below to enable","展开区 · 展开时显示":"Expanded · shown when expanded","固定区 · 始终显示":"Pinned · always visible","隐藏区（顶部）":"Hidden (top)","展开区（中间）· 展开时显示":"Expanded (middle) · shown when expanded","固定区（底部）· Mini 也保留":"Pinned (bottom) · kept in Mini mode","Mini 模式：点击下方区域展开":"Mini mode: click the bottom area to expand","Kimi Status 已连接":"Kimi Status connected","编辑模式：拖拽模块排序，点 ≡ 配置，Esc 或点空白处完成":"Edit mode: drag to reorder, ≡ to configure, Esc or click blank to finish",显示:"Show",隐藏:"Hide",充值页:"Top-up page",控制台:"Console",半宽:"Half",整宽:"Full",显示代理:"Show agents",显示账户:"Show accounts",统计范围:"Range",匀速参照线:"Pace reference",重置时间显示:"Reset time format",倒计时:"Countdown",具体时间:"Absolute time",右侧数据:"Right-side stat",点击小球跳转:"Ball click link",无跳转:"None","侧栏改造（去 logo 上移）":"Sidebar tidy (hide logo)",开启:"On",关闭:"Off","点击完成 Kimi 授权":"Click to authorize Kimi","点击授权 Kimi 额度查询":"Click to authorize quota query","正在打开 Kimi 授权页…":"Opening Kimi authorization…",无法开始授权:"Cannot start authorization","授权中，完成后自动恢复":"Authorizing, resumes automatically",请在新打开的页面完成授权:"Complete authorization in the new page",授权启动失败:"Authorization failed to start","WebSocket 连续重连失败，已暂停自动重连":"WebSocket reconnect failed repeatedly, auto-reconnect paused","等待 server_hello 超时，正在重连…":"server_hello timeout, reconnecting…","Mini 模式":"Mini mode",自定义布局:"Custom layout","完成，进入编辑模式":"Done · enter edit mode","<b>点最底部这一区域</b>把面板收成一行，再点一次展开。哪些模块留在 Mini 可在编辑模式里调整。":"<b>Click the bottom area</b> to collapse the panel to one line; click again to expand. Which modules stay in Mini is adjustable in edit mode.","空闲时显示当前<b>时间</b>，工作时自动<b>计时</b>。点小球播一段动画。":"Shows the current <b>time</b> when idle and <b>counts up</b> while working. Click the ball to play an animation.",'<span class="ksb-walk-hl">长按面板任意位置</span>进入编辑模式，拖动模块到不同区域改变显示方式；点模块右上角 <b>≡</b> 调宽度和专属设置。':'<span class="ksb-walk-hl">Long-press anywhere on the panel</span> to enter edit mode. Drag modules between zones; click <b>≡</b> on a module for width and per-module settings.',"WebSocket 连接建立超时，正在重试…":"WebSocket connection timed out, retrying…","WebSocket 连接失败":"WebSocket connection failed","WebSocket 已断开（{code}{reason}），正在重连…":"WebSocket closed ({code}{reason}), reconnecting…","{date} · 主 {main} · 子 {sub}":"{date} · main {main} · sub {sub}","赠送 {granted} · 充值 {paid}":"Granted {granted} · Paid {paid}","重置 {time}":"Resets {time}",宽度:"Width",点击数据跳转:"Data click link",当前:"Current",切换:"Switch",切换失败:"Switch failed",改名:"Rename",重新授权:"Re-authorize",移除:"Remove",移除失败:"Remove failed",保存:"Save",改名失败:"Rename failed","（需重新授权）":" (needs reauth)","{name}失败：{msg}":"{name} failed: {msg}","改名失败：{msg}":"Rename failed: {msg}","移除失败：{msg}":"Remove failed: {msg}","获取失败：{msg}":"Failed: {msg}","请在授权页完成授权。":"Complete authorization in the opened page.","状态查询失败：{msg}":"Status query failed: {msg}","验证码：":"Code: ","已在新标签页打开授权页，请完成授权；关闭本弹窗不影响授权。":"The authorization page opened in a new tab — complete it there; closing this popup does not affect the process.","授权成功，状态栏会自动恢复显示。":"Authorized. The status bar will resume automatically.","授权未完成（已超时或被取消），请重试。":"Authorization not completed (timed out or cancelled) — please retry.",余额数据异常:"Abnormal balance data",窗口数据异常:"Abnormal window data","余额 {total}（赠送 {granted} · 充值 {paid}）":"Balance {total} (granted {granted} · paid {paid})","状态读取失败，请稍后刷新":"Failed to read status, please refresh","请先粘贴 API Key":"Paste an API Key first","正在验证…":"Verifying…",未授予域名访问权限:"Domain access not granted",保存失败:"Save failed",已保存:"Saved","累计命名 {calls} 次 · 输入 {input} · 输出 {output} tokens":"Named {calls} times · input {input} · output {output} tokens",尚未安装宠物:"No pets installed","下载中…":"Downloading…","安装成功，已切换为新宠物":"Installed — switched to the new pet","安装失败：{msg}":"Install failed: {msg}","已下载 ✓":"Downloaded ✓",下载失败:"Download failed","已复制 ✓":"Copied ✓","复制失败，请用下载":"Copy failed — use download","{date} · 无记录":"{date} · no record","（主 {main} · 子 {sub}）":" (main {main} · sub {sub})",读取失败:"Read failed","读取失败：{msg}":"Read failed: {msg}",导出失败:"Export failed",导出统计:"Export stats","授权本地 CLI":"Authorize local CLI","正在读取本地记录 {pct}%":"Reading local records {pct}%",本地记录已授权:"Local records authorized",状态读取失败:"Failed to read status","连接状态异常，请重试":"Connection abnormal, please retry",本地记录读取失败:"Failed to read local records","当前 Chrome 不支持目录授权":"This Chrome does not support directory access","正在恢复授权…":"Restoring access…","请选择 .kimi-code 文件夹…":"Choose the .kimi-code folder…","目录选择错误：请选择 .kimi-code 文件夹。":"Wrong folder: choose the .kimi-code folder.","连接失败，请重试":"Connection failed, please retry","断开失败，请重试":"Disconnect failed, please retry","建议路径：<code>~/.kimi-code</code><br>目录选择器中按 <b>⌘⇧.</b> 显示隐藏目录。":"Suggested path: <code>~/.kimi-code</code><br>Press <b>⌘⇧.</b> in the directory picker to show hidden folders.","建议路径：<code>%USERPROFILE%\\.kimi-code</code><br>可按 <b>Ctrl+L</b> 后粘贴路径并回车。":"Suggested path: <code>%USERPROFILE%\\.kimi-code</code><br>Press <b>Ctrl+L</b>, paste the path and press Enter.","建议路径：<code>~/.kimi-code</code><br>目录选择器中按 <b>Ctrl+H</b> 显示隐藏目录。":"Suggested path: <code>~/.kimi-code</code><br>Press <b>Ctrl+H</b> in the directory picker to show hidden folders.",统计指标:"Stats metric",活跃热力图:"Activity heatmap",起始日期:"Start date",结束日期:"End date",分享用量:"Share usage",取消:"Cancel",开启长期用量统计:"Enable long-term usage stats","授权读取本机 Kimi CLI 使用记录，用于7天、30天统计。不会保存或上传对话内容。":"Authorize reading local Kimi CLI usage records for 7-day and 30-day stats. Conversation content is never saved or uploaded.","Kimi 账户":"Kimi accounts",去授权:"Authorize","备注名（可留空，授权后可改）":"Label (optional, editable after auth)","+ 添加账户":"+ Add account","粘贴 API Key":"Paste API Key",桌面宠物:"Desktop pet","+ 添加宠物":"+ Add pet","粘贴宠物安装 bash 命令":"Paste pet install bash command",安装:"Install",宠物大小:"Pet size",重置:"Reset",放大:"Enlarge",缩小:"Shrink","新会话 AI 自动命名":"AI auto-rename for new sessions",使用模型:"Model",命名模型:"Naming model","标题带 emoji":"Emoji in title",打开:"On",检查更新:"Check for updates","推荐画廊：":"Galleries: ",用量分享卡片预览:"Usage share card preview","下载 PNG":"Download PNG",复制图片:"Copy image","面板额度条显示当前账户的 5 小时与本周额度。":"The panel quota bars show the current account's 5-hour and weekly quota.","添加后，面板「外部账户」模块会显示对应余额/额度，Key 只保存在本机扩展存储中。":'After adding, the panel "External accounts" module shows its balance/quota. Keys are stored only in local extension storage.',"到 codexpet.top 或 petdex.dev 挑选喜欢的宠物，复制它的安装命令（那段 bash），回到这里点「+ 添加宠物」粘贴即可。<br><br>宠物素材来自社区分享，其权利归属与使用限制以各发布页面为准；本扩展仅提供本地播放功能，不持有也不担保素材的任何权利。":'Pick a pet at codexpet.top or petdex.dev, copy its install command (the bash snippet), and paste it here via "+ Add pet".<br><br>Pet assets are shared by the community; their rights and usage limits belong to the respective publishers. This extension only provides local playback and holds no rights to the assets.',"读取会话的首条与最近消息，由所选模型生成简短标题写回侧边栏；手动改过的名字不会被覆盖。<br><br>开启自动命名后，新会话在第 3 轮对话结束后才命名（首轮内容太少不足以概括）。<br><br>此功能会额外消耗 token：每次重命名输入约 1500~2500 tokens（上下文有 2000 字符硬上限），输出几十到几百 tokens。下方计数器显示累计消耗。":"Reads the first and latest messages of a session and asks the selected model for a short title written back to the sidebar; manually renamed titles are never overwritten.<br><br>With auto-rename on, new sessions are named only after turn 3 (too little content earlier).<br><br>This feature consumes extra tokens: about 1500–2500 input tokens per rename (2,000-char context cap) and tens to hundreds of output tokens. The counter below shows the cumulative usage.","已开启实验性「多标签页侧栏」，页面即将刷新以生效…":'Enabled the experimental "Multi-tab sidebar"; refreshing the page to apply…',"[close]关闭":"Close",收藏:"Bookmark",取消收藏:"Remove bookmark","AI 回复":"AI reply",未命名会话:"Untitled session",按会话分组:"Group by session",最早在前:"Oldest first",最新在前:"Newest first",批量管理:"Manage",列表:"List",卡片:"Cards",全选:"Select all","删除所选（{n}）":"Delete selected ({n})",完成:"Done","暂无收藏内容。可在 AI 回复下方的操作栏中点击星标，将回复加入收藏。":"No bookmarks yet. Click the star in the action bar below an AI reply to bookmark it.",收藏详情:"Bookmark detail",用户提问:"Your question","（收藏时未记录提问）":"(question not recorded when bookmarked)","跳转到原文 →":"Jump to original →",收藏目录:"Bookmark outline",导出收藏:"Export bookmarks",收藏导出:"Bookmark export","导出于 {date} · 共 {n} 条":"Exported {date} · {n} items","Kimi Code 用量":"Kimi Code Usage",每日消耗:"Daily usage","缓存命中 {pct}%":"Cache hit {pct}%","峰值 {date} · {value}":"Peak {date} · {value}","活跃热力图 · {n} 天":"Activity heatmap · {n}d",范围汇总:"Summary",活跃天数:"Active days","{a} / {b} 天":"{a} / {b} d",日均消耗:"Daily average","{v} / 天":"{v} / day",峰值日:"Peak day",总消耗:"Total",此站点未启用面板:"Panel not enabled on this site",已在此站点启用面板:"Panel enabled on this site",在此站点启用:"Enable on this site",重新启用:"Re-enable",未授予站点访问权限:"Site access not granted",启用失败:"Failed to enable",取消失败:"Failed to disable",扩展功能:"Extensions","AI 回复收藏：点击 AI 回复下方的星标即可收藏，在侧栏随时回看；内容只保存在本地。<br><br>自动归档不活跃对话：按静默天数把不活跃的对话自动移入「已完成」，保持「进行中」列表干净。":'AI reply bookmarks: click the star below an AI reply to bookmark it and revisit from the sidebar; content stays on this device.<br><br>Auto-archive inactive chats: moves inactive sessions to "Done" after their idle days threshold, keeping the "Open" list clean.',"AI 回复收藏":"AI reply bookmarks",自动归档不活跃对话:"Auto-archive inactive chats",没有符合条件的对话:"No sessions match the rules",点击解锁自动归档:"Click to unlock auto-archive","单日对话 = 创建后不到 2 天的短会话（当天一次性任务），静默达到天数即自动归档":"Single-day = short sessions used within 2 days of creation (one-off tasks); archived automatically after the idle threshold.","多日对话 = 跨 2 天以上持续使用的会话（隔几天回来一次），静默达到天数即自动归档":"Multi-day = sessions used across more than 2 days (revisited every few days); archived automatically after the idle threshold.","所有对话 = 不论活跃跨度，只要静默达到天数就自动归档（兜底规则）":"Any session = regardless of active span, archived automatically once the idle threshold is reached (fallback rule).","每 24 小时后台自动归档一次":"Auto-archives in the background every 24 hours","每 24 小时后台自动归档一次；上次：{time}，归档 {n} 个对话":"Auto-archives every 24 hours; last run {time}, {n} sessions archived","账户 {n}":"Account {n}","单日对话，静默":"Single-day, idle ≥","多日对话，静默":"Multi-day, idle ≥","所有对话，静默":"Any session, idle ≥",天后归档:"days",重试:"Retry",清理并解锁自动归档:"Archive them & unlock auto-archive","……以及其他 {m} 个对话":"… and {m} more sessions","有 {n} 条对话待归档":"{n} sessions ready to archive",操作失败:"Operation failed",已解锁自动归档:"Auto-archive unlocked","操作失败：{msg}":"Operation failed: {msg}","已移入「已完成」{n} 个对话":'Moved {n} sessions to "Done"',"正在读取会话列表…":"Loading sessions…","已开启 Kimi Web 实验性「多标签页侧栏」，页面即将刷新…":'Enabled the Kimi Web experimental "Multi-tab sidebar"; refreshing the page…',"每 24 小时后台自动整理一次":"Tidies automatically every 24 hours","每 24 小时后台自动整理一次；上次：{time}，归档 {n} 个对话":"Tidies automatically every 24 hours; last run {time}, {n} sessions archived"};function Bo(){return fn}function Uo(){let e="";try{e=B?.getItem(sr)||""}catch{e=""}e!=="zh"&&e!=="en"&&(e=globalThis.navigator?.language?.toLowerCase().startsWith("zh")?"zh":"en");let t=e!==fn;if(fn=e,t)try{typeof Y<"u"&&Y?.storage?.local&&Y.storage.local.set({[or]:e}).catch(()=>{})}catch{}return t}function r(e,t){let n=e;if(e.startsWith("[")){let a=e.indexOf("]");a>1&&(n=e.slice(a+1))}let s=fn==="en"?ar[e]??n:n;if(t)for(let[a,i]of Object.entries(t))s=s.replaceAll(`{${a}}`,String(i));return s}function Wo(e){return r(qo[e]||e)}var jo=50;function Ie(){return{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheCreationTokens:0}}var o={metrics:{inputTokens:0,outputTokens:0,cacheReadTokens:0,cacheCreationTokens:0,lastDuration:0,agentStatus:"idle"},sessionSamples:[],turnDurations:[],agentTotals:{main:Ie()},agentModels:{main:{}},agentModelHint:{},sessionAgentOrder:["main"],secondaryModelName:"",cliSessionSummary:{},activeSubagents:new Set,widgetConfig:cn(null),els:null,lastQuotaPct:{"5h":null,week:null,month:null},quotaResetAt:{"5h":null,week:null,month:null},quotaPeriod:"week",lastWallet:null,lastWalletFetchedAt:"",usageDailyCache:{},usageHourlyCache:{},cliUsageConnected:!1,externalProviders:[],externalUnsupported:[],quotaAuthRequired:!1,petTurnActive:!1,cacheHint:{stage:"idle",lastTouchAt:0,painted:!1}};function xt(e){if(e==="main")return r("主代理");let t=o.sessionAgentOrder.indexOf(e);return t>0?r("子代理 {index}",{index:t}):r("子代理")}function mn(e){let t=typeof e=="string"?e.trim():"";if(t!==Lo)return t?String(t).replace(/^kimi-code\//,"").replace(/^kimi-/,""):"";let n=o.secondaryModelName||"";return n?String(n).replace(/^kimi-code\//,"").replace(/^kimi-/,""):""}function Ae(e){return P(e)+x(e?.outputTokens)}function Ko(e){let t=o.agentModels[e]||{},n=Object.entries(t).sort((s,a)=>Ae(a[1])-Ae(s[1]))[0];return mn(n?n[0]:"")}function os(e){let t=Object.entries(o.agentModels[e]||{}).map(([n,s])=>({model:n,totals:s})).sort((n,s)=>Ae(s.totals)-Ae(n.totals));return t.length?t:[{model:"",totals:o.agentTotals[e]||Ie()}]}function zo(e=[]){let t=new Set(e),n=new Map;for(let s of o.sessionAgentOrder)if(!(s==="main"||t.has(s)))for(let{model:a,totals:i}of os(s)){let l=mn(a),u=n.get(l);u||(u={label:l,totals:Ie(),agents:[]},n.set(l,u)),hn(u.totals,i),u.agents.push(s)}return[...n.values()].sort((s,a)=>Ae(a.totals)-Ae(s.totals))}function ir(e){let t=x(e?.cacheRead);return{inputTokens:Math.max(0,x(e?.input)-t),outputTokens:x(e?.output),cacheReadTokens:t,cacheCreationTokens:0}}function hn(e,t){return e.inputTokens+=x(t?.inputTokens),e.outputTokens+=x(t?.outputTokens),e.cacheReadTokens+=x(t?.cacheReadTokens),e.cacheCreationTokens+=x(t?.cacheCreationTokens),e}function Je(e){return o.agentTotals[e]||(o.agentTotals[e]=Ie()),o.agentModels[e]||(o.agentModels[e]={}),o.sessionAgentOrder.includes(e)||o.sessionAgentOrder.push(e),o.agentTotals[e]}function Yo(e,t){let n={},s=Ie();for(let[i,l]of Object.entries(t||{})){let u=ir(l);n[i]=u,hn(s,u)}o.agentModels[e]=n,o.agentTotals[e]=s,Je(e);let a=Object.entries(n).sort((i,l)=>Ae(l[1])-Ae(i[1]))[0];a&&(o.agentModelHint[e]=a[0])}function Go(e,t,n){Je(e);let s=typeof t=="string"&&t.trim()?t.trim():"";s&&(o.agentModelHint[e]=s);let a=s||o.agentModelHint[e]||"",i=o.agentModels[e],l=i[a]||(i[a]=Ie());return hn(l,n),hn(o.agentTotals[e],n),l}function Vo(){let e=o.widgetConfig.modules,t=["quota5h","quotaWeek"].some(a=>e[a]?.show!=="hidden"),n=e.header?.show!=="hidden"&&e.header?.stat==="balance",s=e.pet?.show!=="hidden"&&e.pet?.stat==="balance";return t||n||s}function bn(e,t="main"){let n=xe(e.usage||e.token_usage),s=e.llmTiming&&typeof e.llmTiming=="object"?e.llmTiming:e,a=e.llmStreamDurationMs??e.llmServerDecodeMs??s.llmStreamDurationMs??s.llmServerDecodeMs,i=No(n.outputTokens,a),l=P(n);o.sessionSamples.push({agentId:t,stepId:e.stepId||e.uuid||"",input:l,output:n.outputTokens,cachePct:l>0?n.cacheReadTokens/l*100:null,speed:i,outMs:Number.isFinite(Number(a))?Number(a):null}),o.sessionSamples.length>jo&&o.sessionSamples.shift()}function Qo(){let e=o.sessionSamples[o.sessionSamples.length-1];e&&(e.turnEnd=!0)}function as(e){o.metrics.lastDuration=e,o.turnDurations.push(e),o.turnDurations.length>jo&&o.turnDurations.shift()}function rr(){Object.keys(o.agentModels).forEach(e=>delete o.agentModels[e]),Object.assign(o.agentModels,{main:{}}),Object.keys(o.agentModelHint).forEach(e=>delete o.agentModelHint[e])}function lr(){Object.keys(o.agentTotals).forEach(e=>delete o.agentTotals[e]),Object.assign(o.agentTotals,{main:Ie()}),o.sessionAgentOrder.length=0,o.sessionAgentOrder.push("main"),rr()}function is(){o.metrics.inputTokens=0,o.metrics.outputTokens=0,o.metrics.cacheReadTokens=0,o.metrics.cacheCreationTokens=0,o.metrics.lastDuration=0,o.metrics.agentStatus="idle",o.sessionSamples.length=0,o.turnDurations.length=0,lr()}var Jo={loading:"正在加载数据统计…",fresh:"暂无历史数据，从现在开始统计",connecting:"本地服务连接中，正在重试…",failing:"连接本地服务失败，正在自动重试",error:"数据显示异常，可让 Kimi 帮忙自检"},At={loading:"统计中…",fresh:"统计中…",connecting:"连接中…",failing:"连接中…",error:"异常"},ur=3e4;function Xo(e={}){if(e.dispatchError||e.fileState==="加载失败")return"error";let t=String(e.wsState||"");return e.kapKnown===!1||t.startsWith("closed")||t==="等kap源"?Number(e.connectingMs)>=ur?"failing":"connecting":e.connected||e.usageDailyOk||e.hasAccum?"ok":e.fileState==="无历史"?"fresh":"loading"}function ea(e,t="unknown"){return t==="exhausted"||t==="unknown"&&e==="idle"?t:e}function gn(e){return e==="exhausted"?"off":e==="unknown"?"warn":Oo(e)}function kn(e){return e==="exhausted"?Zo("额度耗尽","Quota exhausted"):e==="unknown"?Zo("额度未知","Quota unknown"):Wo(e)}function Zo(e,t){return Bo()==="zh"?e:t}var ta=1500,cr={day:1,week:7,month:30},na={day:"24h消耗",week:"7d消耗",month:"30d消耗"},dr={"5h":300*6e4,week:168*36e5};function pr(e,t){if((e==="month"||e==="week"&&o.quotaPeriod==="month")&&Number.isFinite(t)){let n=new Date(t);return n.setMonth(n.getMonth()-1),t-n.getTime()}return dr[e]}var aa={"5h":"quota5h",week:"quotaWeek",month:"quotaMonth"},{metrics:G,sessionSamples:de,turnDurations:fr,activeSubagents:hr}=o,Ce={isDisposed:()=>!1,petUpdateStatus:null,roamPetSetStatus:null,onQuotaReset:null};function ia(e){Ce={...Ce,...e}}function ra(){return Io(de)}function Rt(e,t){let n=Math.max(0,Math.min(100,t)),s=ue(n,0);o.lastQuotaPct[e]=n;let a=o.els?.quota[e];if(!a)return;e==="week"&&a.label&&(a.label.textContent=r(o.quotaPeriod==="month"?"本月":"本周"));let i=Fo(n);a.fill&&(a.fill.style.width=`${n}%`,a.fill.className=`ksb-progress-fill ${i}`),a.pct&&(a.pct.textContent=`${s}%`,a.pct.className=`ksb-quota-pct ${i}`)}function Oe(e,t){e!==void 0&&(o.lastWallet=e),e===null?o.lastWalletFetchedAt="":t&&(o.lastWalletFetchedAt=t),_t()}function mr(){o.els&&(o.els.inputTokens&&(o.els.inputTokens.textContent=U(P(G))),o.els.outputTokens&&(o.els.outputTokens.textContent=U(G.outputTokens)))}function br(){if(!o.els?.cachePct)return;let e=ln(G);o.els.cachePct.textContent=e!=null?`${ue(e)}%`:"--"}function gr(){if(o.els){if(o.els.speedVal){let e=ra(),t=e>0?r("最近有效步骤的加权输出速度"):de.length?r("当前会话暂无可用于计算速度的耗时样本"):r("等待有效耗时样本");o.els.speedVal.textContent=e>0?`${e}tok/s`:"--",o.els.speedVal.title=t,o.els.speedVal.setAttribute("aria-label",`${o.els.speedVal.textContent}，${t}`)}o.els.durationSub&&o.els.durationVal&&(G.lastDuration>0?(o.els.durationVal.textContent=dn(G.lastDuration),o.els.durationSub.hidden=!1):o.els.durationSub.hidden=!0),o.els.durationValue&&(o.els.durationValue.textContent=G.lastDuration>0?dn(G.lastDuration):"--")}}var Ct="",yn=0,Xe=null,Z=null;function rs(e){o.els&&(o.els.statusDot&&(o.els.statusDot.className=`ksb-status-dot ksb-dot-${gn(e)}`),o.els.agentStatus&&(o.els.agentStatus.textContent=kn(e)),Ce.petUpdateStatus?.(e),Ce.roamPetSetStatus?.(e))}function la(){return Ct}function Ze(){Z&&clearTimeout(Z),Z=null,Xe=null,yn=0}function N(e){if(G.agentStatus=e,!o.els)return;let t=Ce.resolveAgentStatus?.(e)??(o.quotaAuthRequired&&e!=="offline"?"unauthorized":e);if(t===Ct){Z&&(clearTimeout(Z),Z=null),Xe=null,rs(t);return}let n=yn-Date.now();if(n<=0){Ct=t,yn=Date.now()+ta,rs(t);return}Xe=t,Z||(Z=setTimeout(()=>{if(Z=null,Ce.isDisposed())return;let s=Xe;Xe=null,!(s==null||s===Ct)&&(Ct=s,yn=Date.now()+ta,rs(s))},n))}var Pe=0,ke=!1,Sn=!1;function ls(){if(Pe=0,Ce.isDisposed()||ke){Sn=!0;return}Sn=!1,mr(),br(),gr(),N(G.agentStatus),ca(),ps(),_t()}function se(){if(Sn=!0,!ke){if(typeof requestAnimationFrame!="function"){ls();return}Pe||(Pe=requestAnimationFrame(ls))}}function ua(){if(!Pe||typeof cancelAnimationFrame!="function"){Pe=0;return}cancelAnimationFrame(Pe),Pe=0}var kr={input:{values:()=>de.map(e=>e.input),fmt:e=>U(e),marks:()=>de.map(e=>e.turnEnd===!0)},output:{values:()=>de.map(e=>e.output),fmt:e=>U(e),marks:()=>de.map(e=>e.turnEnd===!0)},cache:{values:()=>de.map(e=>e.cachePct),fmt:e=>`${ue(e)}%`,marks:()=>de.map(e=>e.turnEnd===!0)},speed:{values:()=>de.map(e=>e.speed),fmt:e=>`${e}tok/s`,marks:()=>de.map(e=>e.turnEnd===!0)},duration:{values:()=>fr,fmt:e=>dn(e)}};function ca(){if(o.els?.sparks)for(let[e,t]of Object.entries(kr)){let n=o.els.sparks[e];yr(n,t.values(),t.fmt,t.marks?.())}}var ge=0,us=new WeakMap,ds=new ResizeObserver(()=>{ke||ge||(ge=requestAnimationFrame(()=>{ge=0,us=new WeakMap,ca()}))});function yr(e,t,n,s){if(!e)return;let a=t.map((C,D)=>({v:C,turn:s?.[D]===!0})).filter(C=>Number.isFinite(C.v));if(!a.length){e.replaceChildren();return}let i=a.map(C=>C.v),l=Math.max(...i),u=Math.min(0,...i),d=l-u||1,c=100,p=28,m=2,g=i.length,T=i.map((C,D)=>{let q=g===1?c/2:m+D/(g-1)*(c-2*m),be=p-m-(C-u)/d*(p-2*m);return[q,be]}),S=us.get(e);(!S||S.width<=0||S.height<=0)&&(S=e.getBoundingClientRect(),us.set(e,S));let _=S.width>0?S.width/c:1,h=S.height>0?S.height/p:1,k=(C,D,q,be)=>`<circle class="${be}" transform="translate(${C.toFixed(1)} ${D.toFixed(1)}) scale(${(1/_).toFixed(4)} ${(1/h).toFixed(4)})" r="${q}"/>`,R=T.map(([C,D])=>`${C.toFixed(1)},${D.toFixed(1)}`).join(" "),[I,F]=T[g-1],K=`${m},${p-m} ${R} ${I.toFixed(1)},${p-m}`,Ke=g===1?c-2*m:(c-2*m)/(g-1),me=T.map(([C,D],q)=>{let be=C.toFixed(1),ze=Math.max(0,Math.min(c,C-Ke/2)),Un=Math.max(1,Math.min(c,C+Ke/2)-ze),$e=a[q].turn?r("第{n}步 · 本轮结束",{n:q+1}):r("第{n}步",{n:q+1});return`<g class="ksb-spark-pt"><line class="ksb-spark-pt-line" x1="${be}" y1="1" x2="${be}" y2="27" stroke="url(#${e.id}-linefade)"/>${k(C,D,2.6,"ksb-spark-pt-dot")}<rect class="ksb-spark-hit" x="${ze.toFixed(1)}" y="0" width="${Un.toFixed(1)}" height="28" fill="transparent"><title>${M($e)} · ${M(n(i[q]))}</title></rect></g>`}).join(""),Le=T.map(([C,D],q)=>a[q].turn?k(C,D,2.2,"ksb-spark-dot"):"").join("");e.innerHTML=`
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
      <polygon class="ksb-spark-area" points="${K}" fill="url(#${e.id}-vfade)"/>
      <polyline class="ksb-spark-line" points="${R}"/>
    </g>
    ${Le}
    ${k(I,F,2.2,"ksb-spark-dot")}
    ${me}`}function Et(){if(ke||!o.els?.chartBars||!o.els.chartTotal)return;if(o.els.chartBars.closest(".ksb-module")?.classList.toggle("ksb-cli-required",!o.cliUsageConnected),o.els.cliLock&&(o.els.cliLock.hidden=o.cliUsageConnected),!o.cliUsageConnected){o.els.chartTotal.textContent=o.standaloneMode?r(At[o.statusLevel]||At.loading):r("需连接"),o.els.chartHitFull&&(o.els.chartHitFull.textContent=""),o.els.chartHitShort&&(o.els.chartHitShort.textContent=""),o.els.chartBars.replaceChildren();return}let t=o.widgetConfig.modules.usageChart?.chartRange||"week",n=cr[t]||7,s=Qe(new Date),a=new Date;a.setDate(a.getDate()-(n-1));let i=Qe(a);o.els.chartLabel&&(o.els.chartLabel.textContent=r(na[t]||na.week)),o.els.chartBars.replaceChildren();let l,u;if(t==="day"){u=[],l={totalTokens:0,cacheHitRate:null};let p=0,m=0;for(let g=23;g>=0;g-=1){let T=un(new Date(Date.now()-g*36e5)),S=o.usageHourlyCache[T],_=S?S.input+S.output:0;u.push({label:`${T.slice(5,10)} ${T.slice(11)}:00`,tokens:_,subTokens:S?.sub?S.sub.input+S.sub.output:0}),p+=S?.input||0,m+=S?.cacheRead||0,l.totalTokens+=_}l.cacheHitRate=p>0?m/p:null}else l=$o(o.usageDailyCache,i,s),u=Do(i,s).map(p=>{let m=o.usageDailyCache[p];return{label:p.slice(5),tokens:m?m.input+m.output:0,subTokens:m?.sub?m.sub.input+m.sub.output:0}});o.els.chartTotal.textContent=l.totalTokens>0?U(l.totalTokens):"--";let d=l.cacheHitRate!=null?`${ue(l.cacheHitRate*100)}%`:"";o.els.chartHitFull&&(o.els.chartHitFull.textContent=d?r("缓存命中 {pct}",{pct:d}):""),o.els.chartHitShort&&(o.els.chartHitShort.textContent=d);let c=Math.max(0,...u.map(p=>p.tokens));for(let{label:p,tokens:m,subTokens:g}of u){let T=m-g,S=document.createElement("span");S.className="ksb-chart-col",S.title=g>0?r("{date} · 主 {main} · 子 {sub}",{date:p,main:U(T),sub:U(g)}):`${p} · ${U(m)}`;let _=document.createElement("span");if(_.className="ksb-chart-stack",g>0&&c>0){let k=document.createElement("span");k.className="ksb-chart-bar sub",k.style.height=`${g/c*100}%`,_.append(k)}let h=document.createElement("span");h.className=g>0?"ksb-chart-bar flat":"ksb-chart-bar",h.style.height=`${Math.max(8,c>0?T/c*100:8)}%`,_.append(h),S.append(_),o.els.chartBars.append(S)}}function ps(){if(!o.els?.agentsList)return;let e=o.widgetConfig.modules.agents?.hiddenAgents||[],t=o.petTurnActive||ce.includes(G.agentStatus),n=[],s=({isMain:a,totals:i,working:l,badge:u,name:d,title:c})=>{if(!(P(i)>0||i.outputTokens>0)&&!l&&!a)return;let m=ln(i);n.push(`
      <div class="ksb-agent-row${a?" main":""}" title="${M(c)}">
        <span class="ksb-agent-id">${u}</span>
        <span class="ksb-agent-model">${M(d)}</span>
        <span class="ksb-agent-metric m-in">${U(P(i))}</span>
        <span class="ksb-agent-metric m-out">${U(i.outputTokens)}</span>
        <span class="ksb-agent-metric m-hit">${m!=null?`${ue(m)}%`:"--"}</span>
      </div>`)};if(!e.includes("main"))for(let{model:a,totals:i}of os("main")){let l=mn(a)||r("主代理");s({isMain:!0,totals:i,working:t,badge:`<span class="ksb-agent-badge main${t?" on":""}">${r("主")}</span>`,name:l,title:`${xt("main")} · ${l}`})}for(let a of zo(e)){let i=a.agents.some(c=>hr.has(c)),l=a.label||r("子代理"),u=a.agents.length>1?`${l}×${a.agents.length}`:l,d=a.agents.slice(0,8).map(c=>`${xt(c)} · ${l}`);a.agents.length>8&&d.push(r("…等 {count} 个",{count:a.agents.length})),s({isMain:!1,totals:a.totals,working:i,badge:`<span class="ksb-agent-badge sub${i?" on":""}">${r("子")}</span>`,name:u,title:d.join(`
`)})}o.els.agentsList.innerHTML=n.join("")}function cs(e){if(e.error){let t=da(e.fetchedAt);return t?{main:cs({...e,error:""}).main,sub:[r("获取失败"),t].filter(Boolean).join(" · "),note:[t,e.error].filter(Boolean).join(" · ")}:{main:r("获取失败"),sub:"",note:e.error}}if(e.kind==="balance")return{main:`${e.currency}${e.total.toFixed(2)}`,sub:"",note:r("赠送 {granted} · 充值 {paid}",{granted:`${e.currency}${e.granted.toFixed(2)}`,paid:`${e.currency}${e.paid.toFixed(2)}`})};if(e.windows?.length){let[t,n]=e.windows,s=e.windows.find(a=>a.resetAt)?.resetAt;return{main:`${ue(t.pct)}%`,sub:n?`${n.label} ${ue(n.pct)}%`:"",note:[e.plan,s?r("重置 {time}",{time:new Date(s).toLocaleString()}):""].filter(Boolean).join(" · ")}}return{main:e.plan||r("已启用"),sub:"",note:""}}function da(e){let t=Date.now()-Number(e||0);if(!Number.isFinite(t)||t<0||!e)return"";if(t<6e4)return r("刚刚");let n=Math.floor(t/6e4);if(n<60)return r("{count} 分钟前",{count:n});let s=Math.floor(n/60);return s<24?r("{count} 小时前",{count:s}):r("{count} 天前",{count:Math.floor(s/24)})}function et(){if(ke)return;let e=o.widgetConfig.modules.external?.hiddenAccounts||[],t=o.externalProviders.filter(a=>!e.includes(a.id));if(o.els?.externalTitle){let a=o.els.externalTitle.closest(".ksb-external-stat"),i=t[0];if(o.els.externalTitle.textContent=i?i.name:r("外部账户"),a&&(i?.consoleUrl?a.dataset.url=i.consoleUrl:delete a.dataset.url),!i)o.els.externalValue.textContent="--",o.els.externalSub.hidden=!0;else{let l=cs(i);o.els.externalValue.textContent=l.main,o.els.externalSub.textContent=l.sub,o.els.externalSub.hidden=!l.sub}}if(!o.els?.externalList)return;if(!t.length){let a=o.externalUnsupported.length,i=e.length&&o.externalProviders.length?r("外部账户")+" · "+r("隐藏"):o.standaloneMode?a?r("已配置 {count} 个供应商，暂不支持余额查询（见本模块设置）",{count:a}):r("在客户端里添加供应商后自动显示余额"):r("在扩展弹窗中配置 API Key");o.els.externalList.innerHTML=`<div class="ksb-external-empty">${i}</div>`;return}let n={};for(let a of t)n[a.name]=(n[a.name]||0)+1;let s=a=>{let i=da(a.fetchedAt);if(a.error&&!i)return r("获取失败");if(a.kind==="balance"){let l=a.error?`${r("获取失败")} · ${i}`:r("API余额");return`<span class="ksb-external-kind">${M(l)}</span><span class="ksb-external-amount">${M(a.currency)}${a.total.toFixed(2)}</span>`}return a.windows?.length?(a.error?`<span class="ksb-external-stale">${M(`${r("获取失败")} · ${i}`)}</span>`:"")+a.windows.map(u=>`<span class="ksb-external-kind">${M(u.label)}</span><span class="ksb-external-amount">${ue(u.pct)}%</span>`).join('<span class="ksb-external-sep"> · </span>'):a.plan?M(a.plan):r("已启用")};o.els.externalList.innerHTML=t.map(a=>{let i=n[a.name]>1?`${M(a.name)} ·${M(a.keyTail)}`:M(a.name),l=cs(a),u=a.consoleUrl?` data-url="${M(a.consoleUrl)}"`:"";return`
        <div class="ksb-external-row${a.consoleUrl?" ksb-clickable":""}"${u} title="${i}${l.note?` · ${M(l.note)}`:""}">
          <span class="ksb-external-name">${i}</span>
          <span class="ksb-external-value${a.error?" err":""}">${s(a)}</span>
        </div>`}).join("")}var Mt={daily:{label:"今日消耗",value:()=>{if(!o.cliUsageConnected)return o.standaloneMode?r(At[o.statusLevel]||At.loading):r("需连接 CLI");let e=o.usageDailyCache[Qe(new Date)],t=e?e.input+e.output:0;return t>0?U(t):"--"}},input:{label:"输入",value:()=>U(P(G))},output:{label:"输出",value:()=>U(G.outputTokens)},cache:{label:"缓存命中",value:()=>{let e=ln(G);return e!=null?`${ue(e)}%`:"--"}},speed:{label:"速度",value:()=>{let e=ra();return e>0?`${e}tok/s`:"--"}},balance:{label:"加油包余额",display:"余额",refreshable:!0,value:()=>{let e=Po(o.lastWallet);return e!=null?`¥${e.toFixed(2)}`:r("余额 --")}}};function fs(){return Object.entries(Mt).map(([e,t])=>[e,t.refreshable?`${r(t.label)}（${r("手动刷新")}）`:r(t.label)])}function hs(){return[["none",r("无跳转")],["console",r("控制台")],["subscription",r("充值页")]]}function _t(){Tr(),Lt()}function Sr(e){let t=new Date(e);if(Number.isNaN(t.getTime()))return"";let n=s=>String(s).padStart(2,"0");return`${n(t.getMonth()+1)}-${n(t.getDate())} ${n(t.getHours())}:${n(t.getMinutes())}`}function wr(e){let t=[r(e.label)],n=o.widgetConfig.modules.header?.dataLink;n==="console"?t.push(r("打开 Kimi Code 控制台")):n==="subscription"&&t.push(r("查看 / 充值额度"));let s=o.lastWalletFetchedAt;return e.refreshable&&s&&t.push(`${r("数据时间")} ${Sr(s)}（${r("快照")}）`),t.join(" · ")}function pa(e,t,n){e&&(e.textContent=t.value()),n&&(n.hidden=!t.refreshable)}function Lt(){if(!o.els?.petTotal||o.cacheHint?.painted)return;let e=Mt[o.widgetConfig.modules.pet?.stat]||Mt.daily;o.els.petLabel&&(o.els.petLabel.textContent=r(e.display||e.label)),pa(o.els.petTotalText||o.els.petTotal,e,o.els.petRefresh)}function Tr(){if(!o.els?.headerStatValue)return;let e=o.widgetConfig.modules.header?.stat||"balance",t=Mt[e]||Mt.balance;o.els.headerStatLabel&&(o.els.headerStatLabel.textContent=r(t.display||t.label));let n=o.widgetConfig.modules.header?.dataLink!=="none";o.els.headerStat&&(o.els.headerStat.dataset.link=n?"1":"",o.els.headerStat.title=wr(t)),pa(o.els.headerStatText||o.els.headerStatValue,t,o.els.headerRefresh)}function vr(e){let t=Math.floor(e/6e4);if(t<1)return r("即将重置");let n=Math.floor(t/60),s=t%60;if(n<1)return`${t}m`;let a=Math.floor(n/24),i=n%24;return a>=1?`${a}d${i?`${i}h`:""}`:`${n}h${s?`${s}m`:""}`}function xr(e){let t=Math.floor(e/6e4);if(t<1)return r("即将重置");let n=Math.floor(t/60);if(n<1)return`${t}m`;let s=Math.floor(n/24);return s>=1?`${s}d`:`${n}h`}function Ar(e,t){let n=Math.floor(e/6e4),s=new Date(t),a=`${String(s.getMonth()+1).padStart(2,"0")}-${String(s.getDate()).padStart(2,"0")} ${String(s.getHours()).padStart(2,"0")}:${String(s.getMinutes()).padStart(2,"0")}`;if(n<1)return`${r("即将重置")}（${a}）`;let i=Math.floor(n/60),l=n%60,u=Math.floor(i/24);return`${u>=1?r("{days}天{hours}小时后重置",{days:u,hours:i%24}):i>=1?r("{hours}小时{minutes}分钟后重置",{hours:i,minutes:l}):r("{totalMin}分钟后重置",{totalMin:n})}（${a}）`}var Cr=[r("周日"),r("周一"),r("周二"),r("周三"),r("周四"),r("周五"),r("周六")];function sa(e,{short:t=!1}={}){let n=new Date(e),s=new Date,a=d=>String(d).padStart(2,"0"),i=`${a(n.getHours())}:${a(n.getMinutes())}`;if(n.getFullYear()===s.getFullYear()&&n.getMonth()===s.getMonth()&&n.getDate()===s.getDate())return i;let u=Cr[n.getDay()];return t?u:`${u}${i}`}var O=null;function tt(e,t){o.quotaResetAt[e]=t,Mr(e);let n=o.els?.quota[e]?.reset;if(!n)return;let s=n.querySelector(".ksb-reset-full"),a=n.querySelector(".ksb-reset-short"),i=o.widgetConfig.modules[aa[e]]?.resetFormat==="absolute";if(n.classList.toggle("ksb-abs",i),!Number.isFinite(t)){s&&(s.textContent=""),a&&(a.textContent=""),oa(e,"");return}let l=t-Date.now();s&&(s.textContent=l>0?i?sa(t):vr(l):r("即将重置")),a&&(a.textContent=l>0?i?sa(t,{short:!0}):xr(l):r("即将重置")),oa(e,Ar(Math.max(l,0),t)),l<=0&&!ke&&!O&&(O=setTimeout(()=>{O=null,Ce.onQuotaReset?.()},15e3))}function Mr(e){let t=o.els?.quota[e]?.pace;if(!t)return;if(o.widgetConfig.modules[aa[e]]?.pace===!1){t.hidden=!0;return}let n=o.quotaResetAt[e],s=pr(e,n),a=Number.isFinite(n)?n-Date.now():NaN;if(!Number.isFinite(a)||!Number.isFinite(s)||a>s){t.hidden=!0;return}let i=Math.max(0,Math.min(1,1-a/s));t.style.left=`${i*100}%`,t.hidden=!1}function oa(e,t){let n=o.els?.quota[e]?.pct?.closest(".ksb-quota-group");n&&(n.title=t)}function fa(e){if(e!==ke){if(ke=e,!e){Sn?se():ls(),et(),Et();return}ua(),ge&&cancelAnimationFrame(ge),ge=0,O&&clearTimeout(O),O=null,Ze()}}function $t(e){o.lastQuotaPct[e]=null;let t=o.els?.quota[e];t?.label&&e==="week"&&(t.label.textContent=r("本周")),t?.fill&&(t.fill.style.width="0%",t.fill.className="ksb-progress-fill"),t?.pct&&(t.pct.textContent="--",t.pct.className="ksb-quota-pct"),tt(e,null),O&&!["5h","week","month"].some(n=>Number.isFinite(o.quotaResetAt[n]))&&(clearTimeout(O),O=null)}function ha(){O&&clearTimeout(O),O=null,o.quotaPeriod="week";for(let e of["5h","week","month"])$t(e);Oe(null)}function ma(){ke=!1,ua(),Z&&clearTimeout(Z),Z=null,Xe=null,ds.disconnect(),ge&&cancelAnimationFrame(ge),ge=0,O&&clearTimeout(O),O=null}function ba(){return{destroy(){}}}var bs="loading",ga="stars",gs="nostars",ka=["yaoyiyao","wink","hover","hover100","wink_stop","paopao_stop"],ya=["yaoyiyao","wink","hover","hover100"],Sa=["wink","look_right_stop"],Rr=8e3,Er=1e4,wa=[120,360],A=null,ks=null,Ta=null,j="idle",ee="",Ut=!1,Fe=!1,qe=!1,Nt=null,As="",Cs=0,Pt=Date.now(),nt=null,He=null,Tn=null,rt=!1,vn=!0,xn=!0,An=!0,Ot=!1,Me=!1,lt=!1,Dt=!1,st=0,ot=null,wn=0,_r=["thinking","executing","replying","subagent","ratelimit"];var Lr="kimi-statusbar.petPos";var $r=200,at=null,ms=!1,ys=!1,It="",va=null,Ss=1,Re={isDisposed:()=>!1,getSessionId:()=>""};function Ca(e){Re={...Re,...e},it(),Me=!1,Ot=!1,j="idle",ee="",Ut=!1,qe=!1,lt=!1,vn=!0,xn=!0,An=!0,rt=!1}function ut(){return Me||!Ot||!vn||!xn||!An||La()||!rt}function oe(){return!ut()}function xa(e,t){e&&e.textContent!==t&&(e.textContent=t)}function ws(){nt||!oe()||(nt=setInterval(Ee,1e3),Ee())}function Ht(){nt&&clearInterval(nt),nt=null}function Ee(){if(!oe()||!o.els?.petClock||!o.els.petClockNum||o.cacheHint?.painted)return;let e=s=>String(s).padStart(2,"0"),t,n="";if(_r.includes(j)){let s=Math.floor((Date.now()-Pt)/1e3),a=s%60,i=Math.floor(s/60)%60,l=Math.floor(s/3600);t=l>0?`${l}:${e(i)}:${e(a)}`:`${i}:${e(a)}`}else{let s=new Date,a=s.getHours();t=`${a%12===0?12:a%12}:${e(s.getMinutes())}`,n=a<12?"AM":"PM"}o.els.petClock.hidden!==!1&&(o.els.petClock.hidden=!1),xa(o.els.petClockNum,t),xa(o.els.petAmpm,n)}function Ma(){return Pt}function Ra(e){Pt=e,Ee()}function Dr(e){let t=gn(e);return t==="off"?"gray":t==="warn"?"red":"blue"}function Ft(){if(!oe()||!o.els?.petCanvas)return;let e=Dr(j);o.els.petCanvas.dataset.appearance!==e&&(o.els.petCanvas.dataset.appearance=e)}function pe(){Nt&&clearTimeout(Nt),Nt=null}function Ea(){if(pe(),!oe()||j!=="idle"||!A||!lt)return;let e=Rr+Math.random()*Er;Nt=setTimeout(()=>{if(Nt=null,!oe()||j!=="idle"||$a()||!A){Ea();return}let t=Sa[Math.floor(Math.random()*Sa.length)];Be(t,{returnToBase:!0})},e)}function _a(){let e=o.els?.petCanvas;if(!e||e.isConnected===!1)return!1;let t=e.getBoundingClientRect?.();return t?t.width>0&&t.height>0:e.clientWidth>0||e.offsetWidth>0}function La(){let e=o.widgetConfig.orderMini.includes("pet");return!!o.els?.widget?.classList.contains("ksb-mini")&&!e}function $a(){return!!(A?.loaded&&A?.isPlaying&&!A?.animator?.isPaused)}function Nr(){return!!(A?.loaded&&ee&&$a())}function qt(){Dt=!1,st&&typeof cancelAnimationFrame=="function"&&cancelAnimationFrame(st),st=0;try{A?.stopRendering?.()}catch{}}function Wt(){if(!Me){if(!oe()){Ht(),pe(),Bt();return}Dt||st||(Dt=!0,typeof requestAnimationFrame=="function"?st=requestAnimationFrame(()=>{st=0,Dt=!1,V()}):(Dt=!1,V()))}}function Ir(){if(typeof ResizeObserver!="function")return;let e=o.els?.petCanvas;!e||Tn===e||(He?.disconnect(),Tn=e,He=new ResizeObserver(()=>{let t=_a();t!==rt&&(rt=t,Wt())}),He.observe(e))}function Bt(){if(!A||!lt||ut()){qt();return}if(Nr()){try{A.startRendering()}catch{}return}qt();try{A.drawFrame?.()}catch{}}function V(){if(rt=_a(),Ir(),ut()){Ht(),pe(),Bt();return}oe()&&!La()&&rt?nt||ws():(Ht(),pe()),Ft(),vs(),!qe&&ee!==Na()&&$s(),j==="idle"?Ea():pe(),Bt()}function Ms(e){let t=!!e;t!==vn&&(vn=t,Wt())}function Rs(e){let t=e!==!1;t!==xn&&(xn=t,Wt())}function Es(e){let t=!!e;t!==An&&(An=t,Wt())}function _s(e){let t=!!e;t!==Ot&&(Ot=t,Wt())}function Pr(){ot&&clearTimeout(ot),ot=null}function it(){Pr(),wn=0}function Ts(){qt();let e=A;if(A=null,ks=null,ee="",Ut=!1,Fe=!1,qe=!1,lt=!1,pe(),!!e)try{e.cleanup()}catch{}}function Aa(e){if(Me||A||!e||o.els?.petCanvas!==e||ot||wn>=wa.length)return;let t=wa[wn];wn+=1,ot=setTimeout(()=>{ot=null,!(Me||A||o.els?.petCanvas!==e)&&Da()},t)}function Ls(){it(),Da()}function Da(){let e=es();if(A&&o.els?.petCanvas&&o.els.petCanvas===ks){it(),V();return}if(Ts(),Tn=null,He?.disconnect(),He=null,!o.els?.petCanvas){it(),Ht(),pe();return}if(!e?.Rive||!e?.RuntimeLoader){if(Ft(),ws(),!Me){let s=o.els.petCanvas;Mo().then(a=>{!a||Me||o.els?.petCanvas!==s||Ls()})}return}let t=o.els.petCanvas,n;try{let s=Y.runtime.getURL("rive/rive.wasm"),a=Y.runtime.getURL("rive/kimi_avatar_web-PnsTWI-X.riv");e.RuntimeLoader.setWasmUrl(s),e.RuntimeLoader.setWasmFallbackUrl(null),n=new e.Rive({src:a,canvas:t,autoplay:!1,fit:e.Fit?.Contain,alignment:e.Alignment?.Center,onLoad:()=>{A===n&&(it(),lt=!0,Ia(),V())},onStop:i=>{A!==n||Fe||!(Array.isArray(i?.data)?i.data:[]).includes(ee)||(qt(),queueMicrotask(()=>{if(!(A!==n||Fe)){if(ee===bs&&ce.includes(j)){Be(bs);return}ee===gs&&(Ut=!1),qe&&(qe=!1,$s()),V()}}))},onLoadError:i=>{A===n&&(console.warn("[Kimi Status] 吉祥物动画加载失败",i),Ts(),Aa(t))}})}catch(s){console.warn("[Kimi Status] 吉祥物动画加载失败",s),Aa(t);return}A=n,ks=t,lt=!1,Ft(),V(),ws(),Ta!==t&&(t.addEventListener("click",s=>{s.stopPropagation(),W(s)&&(Or(),pn(o.widgetConfig.modules.pet?.ballLink))}),Ta=t)}function Be(e,{returnToBase:t=!1}={}){if(!(!A||ut())){pe();try{Fe=!0,qe=t,A.stop(),A.play(e),ee=e,Bt()}catch(n){console.warn("[Kimi Status] 吉祥物动画切换失败",n)}finally{Fe=!1}}}function Na(){return ce.includes(j)?bs:""}function $s(){if(ut())return;if(Ut&&ee!==gs){Be(gs,{returnToBase:!0});return}let e=Na();if(!e){pe(),Fe=!0;try{A?.stop()}finally{Fe=!1}ee="",qe=!1,Bt();return}ee===e&&A?.playingAnimationNames?.includes(e)||Be(e)}function Ia(){Ft(),$s()}function Ds(){As=Re.getSessionId(),o.petTurnActive=!!Re.getSessionId(),Cs=Date.now()}function jt(){As="",o.petTurnActive=!1,Cs=0}function Pa(){let e=o.petTurnActive&&As===Re.getSessionId()&&Date.now()-Cs>1e3;jt(),e&&Hr()}function Or(){let e=ka[Math.floor(Math.random()*ka.length)];Be(e,{returnToBase:!0})}function Oa(){let e=ya[Math.floor(Math.random()*ya.length)];Be(e,{returnToBase:!0})}function Hr(){!A||ut()||ee===ga||(Ut=!0,Be(ga,{returnToBase:!0}))}function vs(){if(!(!oe()||!o.els?.petStatusText)){if(!o.cacheHint?.painted){let e=kn(j);o.els.petStatusText.textContent!==e&&(o.els.petStatusText.textContent=e)}o.els.petStatus.dataset.status!==j&&(o.els.petStatus.dataset.status=j)}}function Cn(e){if(e===j){oe()&&vs(),Ft();return}let t=j;j=e,oe()&&vs(),ce.includes(e)&&!ce.includes(t)?Pt=Date.now():ce.includes(e)||(Pt=Date.now()),Ee(),Ia(),oe()&&V()}function Ha(){Me=!0,Ot=!1,it(),Ht(),pe(),He?.disconnect(),He=null,Tn=null,qt(),Ts(),jt(),xs()}function Fr(e){try{at?.setStatus(e)}catch{}}async function qr(){if(at||ms||Re.isDisposed()||!ys||!It||!document.body)return;ms=!0;let e=It,t=va;try{let n=await ba({imageUrl:e,position:t,zIndex:9998,scale:Ss,look:{enabled:!0,radius:$r},onPositionChange:s=>{va=s,Y.storage.local.set({[Lr]:s}).catch(()=>{})}});if(Re.isDisposed()||!ys||e!==It){n.destroy();return}at=n,Fr(la()||"idle")}catch(n){console.warn("[Kimi Status] 桌宠加载失败",n)}finally{ms=!1}}function xs(){if(at){try{at.destroy()}catch{}at=null}}function Br(e){let t=Number(e);return Number.isFinite(t)?Math.min(150,Math.max(50,Math.round(t)))/100:1}function Fa(e){if(Re.isDisposed())return;let t=e?.enabled===!0,n=typeof e?.activeId=="string"?e.activeId:"",s=Br(e?.scale),a=typeof e?.revision=="number"?e.revision:0,i=e?.assetExt==="png"?"png":"webp",l=t&&n?`/kcm/pet/active.${i}?v=${encodeURIComponent(a)}`:"",u=l!==It||s!==Ss;ys=t,It=l,Ss=s,u&&xs(),t&&l?qr():t||xs()}var Kt=null,zt=null;function Ur(){if(!Kt||!zt)return;let e=zt.steps[zt.index].anchor();if(!e||!e.isConnected){Ns();return}let t=e.getBoundingClientRect();if(t.width===0&&t.height===0){Ns();return}let n=4,s=Kt.querySelector(".ksb-walk-spot");s.style.left=`${t.left-n}px`,s.style.top=`${t.top-n}px`,s.style.width=`${t.width+n*2}px`,s.style.height=`${t.height+n*2}px`;let a=Kt.querySelector(".ksb-walk-bubble");a.style.visibility="hidden",a.style.left="0px",a.style.top="0px";let i=a.offsetWidth,l=a.offsetHeight,u=t.right+14,d=!1;u+i>window.innerWidth-12&&(u=Math.max(12,t.left-14-i),d=!0);let c=Math.max(12,Math.min(t.top+t.height/2-l/2,window.innerHeight-l-12));a.style.left=`${u}px`,a.style.top=`${c}px`,a.style.visibility="",a.classList.toggle("ksb-walk-flip",d);let p=Math.max(16,Math.min(t.top+t.height/2-c,l-16));a.style.setProperty("--ksb-walk-arrow-y",`${p}px`)}function Ns(){let e=zt?.onSkip;Is(),e?.()}function Wr(e){e.key==="Escape"&&(e.stopPropagation(),Ns())}function Is(){document.removeEventListener("keydown",Wr,!0),window.removeEventListener("resize",Ur),Kt?.remove(),Kt=null,zt=null}function Mn(e,t,n,s){return`<button type="button" class="ksb-menu-opt${s?" ksb-on":""}" aria-pressed="${s}" data-kind="${e}" data-value="${M(String(t))}">${n}</button>`}function qa(e,t){let n=[...e.querySelectorAll("button.ksb-menu-opt")];(t&&n.find(a=>a.dataset.kind===t.kind&&a.dataset.value===t.value)||n.find(a=>a.getAttribute("aria-pressed")==="true")||n[0])?.focus?.()}function Ba(e,t){let n={ArrowUp:-1,ArrowDown:1,ArrowLeft:-1,ArrowRight:1}[e.key];if(!n)return;let i=[...((e.key==="ArrowLeft"||e.key==="ArrowRight")&&e.target.closest?.(".ksb-menu-opts")||t).querySelectorAll("button.ksb-menu-opt")];if(!i.length)return;let l=i.indexOf(e.target);e.preventDefault(),e.stopPropagation(),i[(l+n+i.length)%i.length].focus()}var Wa="kimi-statusbar.mini";var Hs="kimi-statusbar.config",Fs={header:"标题行",input:"输入",cache:"缓存命中",output:"输出",speed:"速度",duration:"上轮耗时",quota5h:"5h 额度",quotaWeek:"本周额度",usageChart:"消耗量",pet:"宠物",agents:"子代理",external:"外部账户"},H=!1,ye=null,ct=null,Yt=null,E=null,Vt=!1,L={isDisposed:()=>!1,manualRefresh:()=>{},beginOAuth:()=>{},fetchQuota:()=>{},fetchExternalProviders:()=>{},cliLockAccumulate:!1,disableCacheHint:!1,enableSidebarTidyMenu:!1,onConfigChange:null};function ja(e){L={...L,...e}}function Ua(e,t){return`
    <div class="ksb-quota-group">
      <div class="ksb-quota-head">
        <span class="ksb-quota-label" id="ksb-${e}-label">${t}</span>
        <span class="ksb-reset" id="ksb-${e}-reset"><span class="ksb-reset-full"></span><span class="ksb-reset-short"></span></span>
        <span class="ksb-quota-pct" id="ksb-${e}-pct">--</span>
      </div>
      <div class="ksb-progress" id="ksb-${e}-progress"><div class="ksb-progress-fill ksb-low" id="ksb-${e}-fill" style="width:0%"></div><span class="ksb-pace" id="ksb-${e}-pace" hidden></span></div>
    </div>`}var jr={input:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${r("输入")}</span>
      <span class="ksb-stat-value" id="ksb-input-tokens">0</span>
    </div>
    <svg class="ksb-spark ksb-spark-input" id="ksb-input-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,cache:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${r("缓存命中")}</span>
      <span class="ksb-stat-value" id="ksb-cache-pct">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-cache" id="ksb-cache-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,output:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${r("输出")}</span>
      <span class="ksb-stat-value" id="ksb-output-tokens">0</span>
    </div>
    <svg class="ksb-spark ksb-spark-output" id="ksb-output-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,speed:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${r("速度")}<span class="ksb-stat-sub" id="ksb-duration-sub" hidden><span class="ksb-duration-word">${r("上轮")}</span><span id="ksb-duration-val"></span></span></span>
      <span class="ksb-stat-value" id="ksb-speed-val">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-speed" id="ksb-speed-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,duration:()=>`
    <div class="ksb-stat">
      <span class="ksb-stat-label">${r("上轮耗时")}</span>
      <span class="ksb-stat-value" id="ksb-duration-value">--</span>
    </div>
    <svg class="ksb-spark ksb-spark-duration" id="ksb-duration-spark" viewBox="0 0 100 28" preserveAspectRatio="none"></svg>`,quota5h:()=>Ua("5h","5h"),quotaWeek:()=>Ua("week",r("本周")),pet:()=>`
    <div class="ksb-pet">
      <div class="ksb-pet-clip"><canvas class="ksb-pet-canvas" id="ksb-pet-canvas" width="112" height="112"></canvas></div>
      <div class="ksb-pet-stats">
        <div class="ksb-pet-total-row">
          <span class="ksb-pet-label-row">
            <span class="ksb-quota-label" id="ksb-pet-label">${r("今日消耗")}</span>
            <button type="button" class="ksb-stat-refresh" id="ksb-pet-stat-refresh" title="${r("刷新余额")}" hidden>${Ka}</button>
          </span>
          <span class="ksb-pet-total" id="ksb-pet-total">
            <span id="ksb-pet-total-text">--</span>
          </span>
        </div>
        <span class="ksb-pet-status" id="ksb-pet-status" data-status="idle"><span id="ksb-pet-status-text">${r("空闲")}</span><span class="ksb-pet-clock" id="ksb-pet-clock" hidden><span id="ksb-pet-clock-num"></span><span id="ksb-pet-ampm"></span></span></span>
      </div>
    </div>`,usageChart:()=>`
    <div class="ksb-chart">
      <div class="ksb-chart-head">
        <span class="ksb-quota-label" id="ksb-chart-label">${r("本周消耗")}</span>
        <span class="ksb-chart-hit"><span class="ksb-chart-hit-full" id="ksb-chart-hit-full"></span><span class="ksb-chart-hit-short" id="ksb-chart-hit-short"></span></span>
      </div>
      <span class="ksb-chart-total" id="ksb-chart-total">--</span>
      <div class="ksb-chart-bars" id="ksb-chart-bars"></div>
    </div>
    ${L.cliLockAccumulate?`<button type="button" class="ksb-cli-lock" id="ksb-cli-lock" disabled>
      <span id="ksb-status-sentence">${r("正在加载数据统计…")}</span><small id="kcm-data-status"></small>
    </button>`:`<button type="button" class="ksb-cli-lock" id="ksb-cli-lock">
      <span>${r("连接本地 CLI")}</span><small>${r("开启24h、7d、30d统计")}</small>
    </button>`}`,agents:()=>`
    <div class="ksb-agents">
      <div class="ksb-agents-head">
        <span class="ksb-quota-label">${r("代理")}</span>
        <span class="ksb-agent-metric m-in">${r("输入")}</span>
        <span class="ksb-agent-metric m-out">${r("输出")}</span>
        <span class="ksb-agent-metric m-hit">${r("命中")}</span>
      </div>
      <div class="ksb-agents-list" id="ksb-agents-list"></div>
    </div>`,external:()=>`
    <div class="ksb-stat ksb-external-stat">
      <span class="ksb-stat-label"><span id="ksb-external-title">${r("外部账户")}</span><span class="ksb-stat-sub" id="ksb-external-sub" hidden></span></span>
      <span class="ksb-stat-value" id="ksb-external-value">--</span>
    </div>
    <div class="ksb-agents ksb-external-full">
      <div class="ksb-agents-head">
        <span class="ksb-quota-label">${r("外部账户")}</span>
      </div>
      <div class="ksb-external-list" id="ksb-external-list"></div>
    </div>`},Ka='<svg class="ksb-stat-refresh-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M13.4 8a5.4 5.4 0 1 1-1.6-3.85" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M13.3 1.7v3.1h-3.1" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';function Kr(){return`
    <div class="ksb-header">
      <span class="ksb-status-dot ksb-dot-idle" id="ksb-status-dot"></span>
      <span class="ksb-title" title="${r("点击重置并重新拉取数据")}"><span class="ksb-title-long">Kimi Code</span><span class="ksb-title-brief">Kimi</span></span>
      <span class="ksb-agent-status" id="ksb-agent-status">${r("空闲")}</span>
      <span class="ksb-header-stat" id="ksb-header-stat">
        <span class="ksb-header-stat-label" id="ksb-header-stat-label">${r("余额")}</span>
        <span class="ksb-header-stat-value" id="ksb-header-stat-value">
          <button type="button" class="ksb-stat-refresh" id="ksb-header-stat-refresh" title="${r("刷新余额")}" hidden>${Ka}</button>
          <span id="ksb-header-stat-text">--</span>
        </span>
      </span>
    </div>`}function Ps(e){let t=document.createElement("div");t.className="ksb-module"+(o.widgetConfig.modules[e]?.span===2?" ksb-span-2":""),t.dataset.module=e,t.innerHTML=`${e==="header"?Kr():jr[e]()}<button type="button" class="ksb-module-badge" aria-label="${r(Fs[e])} · ${r("模块设置")}" aria-controls="ksb-edit-menu" aria-expanded="false" title="${r("模块设置")}">≡</button>`,t.querySelector(".ksb-module-badge").addEventListener("click",n=>{n.stopPropagation(),W(n)&&H&&Qa(e)}),t.addEventListener("pointerdown",n=>sl(n,t));for(let n of t.querySelectorAll(".ksb-stat-refresh"))n.addEventListener("click",s=>{s.stopPropagation(),!(H||n.classList.contains("spinning"))&&(n.classList.add("spinning"),L.refreshBalance?.(),setTimeout(()=>n.classList.remove("spinning"),1200))});return e==="header"&&(t.querySelector(".ksb-title").addEventListener("click",n=>{n.stopPropagation(),W(n)&&!H&&L.manualRefresh()}),t.querySelector(".ksb-header-stat")?.addEventListener("click",n=>{n.stopPropagation(),!(!W(n)||H)&&pn(o.widgetConfig.modules.header?.dataLink)})),e==="usageChart"&&t.querySelector(".ksb-cli-lock")?.addEventListener("click",n=>{n.stopPropagation(),!(!W(n)||H||L.cliLockAccumulate)&&Y.runtime.sendMessage({type:"cli.usage.open_settings"}).catch(()=>{})}),t}function Os(e){let t=document.createElement("span");return t.className="ksb-zone-label",t.textContent=e,t}function zr(e){let t=e.querySelector(".ksb-region-full"),n=e.querySelector(".ksb-region-mini");if(t.replaceChildren(),n.replaceChildren(),e.querySelector(".ksb-region-hidden")?.remove(),H){let s=document.createElement("div");s.className="ksb-region ksb-region-hidden",s.append(Os(r("隐藏区 · 拖到下方启用")));for(let a of o.widgetConfig.orderHidden)s.append(Ps(a));e.insertBefore(s,t),t.append(Os(r("展开区 · 展开时显示"))),n.append(Os(r("固定区 · 始终显示")))}for(let s of o.widgetConfig.orderFull)t.append(Ps(s));for(let s of o.widgetConfig.orderMini)n.append(Ps(s))}function _n(){let e=document.getElementById("ksb-widget");if(e){zr(e),Vr(),Ln(),se(),et(),Oe(o.lastWallet);for(let t of["5h","week","month"])o.lastQuotaPct[t]!=null&&Rt(t,o.lastQuotaPct[t]),tt(t,o.quotaResetAt[t]);Et(),Lt(),Ls()}}function Qt(e,{persist:t=!1}={}){let n=o.widgetConfig,s=cn(L.resolveConfig?L.resolveConfig(e):e);if(JSON.stringify(n)!==JSON.stringify(s)){if(o.widgetConfig=s,_n(),L.onConfigChange?.(o.widgetConfig),Vo()&&L.fetchQuota(),o.widgetConfig.modules.external?.show!=="hidden"&&L.fetchExternalProviders(),t&&L.persistConfig)L.persistConfig(n,o.widgetConfig);else if(t)try{Y.storage.local.set({[Hs]:o.widgetConfig}).catch(()=>{})}catch{}}}async function za(){if(!L.isDisposed())try{let e=L.configRevision?.(),t=await Y.storage.local.get(Hs);if(L.isDisposed()||e!==L.configRevision?.())return;Qt(t[Hs])}catch(e){console.warn("[Kimi Status] 读取面板配置失败",e)}}function Yr(){let e=document.createElement("div");e.id="ksb-widget",e.setAttribute("role","region"),e.setAttribute("aria-label","Monitor"),e.tabIndex=0,e.addEventListener("keydown",n=>{W(n)&&n.target===e&&!H&&!o.quotaAuthRequired&&(n.key==="Enter"||n.key===" ")&&(n.preventDefault(),Ga(),e.querySelector(".ksb-module-badge")?.focus?.())}),e.addEventListener("click",Gr),e.addEventListener("keydown",n=>{W(n)&&o.quotaAuthRequired&&(n.key==="Enter"||n.key===" ")&&(n.preventDefault(),L.beginOAuth())}),e.innerHTML=`
    <div class="ksb-auth-banner" id="ksb-auth-banner" hidden><span class="ksb-auth-banner-text" id="ksb-auth-banner-text">点击完成 Kimi 授权</span><small>授权后显示额度与预警</small></div>
    <div class="ksb-region ksb-region-full"></div>
    <div class="ksb-region ksb-region-mini"></div>
    <div class="ksb-edit-menu" id="ksb-edit-menu" role="menu" aria-label="${r("模块设置")}" hidden></div>
  `,e.querySelector(".ksb-region-mini").addEventListener("click",n=>{n.stopPropagation(),!(!W(n)||H||o.quotaAuthRequired)&&(Jr(),o.widgetConfig.orderMini.includes("pet")&&Oa())}),e.querySelector("#ksb-edit-menu").addEventListener("click",n=>{if(n.stopPropagation(),!W(n))return;let s=n.target.closest(".ksb-menu-opt");s?.dataset.kind&&ye&&nl(ye,s.dataset.kind,s.dataset.value)});let t=e.querySelector("#ksb-edit-menu");return t.addEventListener("keydown",n=>{if(n.key==="Escape"){n.preventDefault(),n.stopPropagation(),dt({restoreFocus:!0}),ye=null;return}Ba(n,t)}),e.addEventListener("pointerdown",Xr),e.addEventListener("pointerup",Gt),e.addEventListener("pointercancel",Gt),e.addEventListener("pointermove",n=>{ct&&Math.hypot(n.clientX-ct.x,n.clientY-ct.y)>8&&Gt()}),e}function Gr(e){if(W(e)){if(Vt){Vt=!1;return}if(o.quotaAuthRequired){L.beginOAuth();return}H&&!e.target.closest(".ksb-module")&&!e.target.closest(".ksb-edit-menu")&&Bs()}}function Vr(){let e=n=>document.getElementById(n),t=e("ksb-widget");o.els={widget:t,statusDot:e("ksb-status-dot"),headerStat:e("ksb-header-stat"),headerStatLabel:e("ksb-header-stat-label"),headerStatValue:e("ksb-header-stat-value"),headerStatText:e("ksb-header-stat-text"),headerRefresh:e("ksb-header-stat-refresh"),authBanner:e("ksb-auth-banner"),authBannerText:e("ksb-auth-banner-text"),regionFull:t?.querySelector(".ksb-region-full"),regionMini:t?.querySelector(".ksb-region-mini"),editMenu:e("ksb-edit-menu"),inputTokens:e("ksb-input-tokens"),outputTokens:e("ksb-output-tokens"),cachePct:e("ksb-cache-pct"),speedVal:e("ksb-speed-val"),durationSub:e("ksb-duration-sub"),durationVal:e("ksb-duration-val"),durationValue:e("ksb-duration-value"),agentStatus:e("ksb-agent-status"),chartLabel:e("ksb-chart-label"),chartTotal:e("ksb-chart-total"),chartHitFull:e("ksb-chart-hit-full"),chartHitShort:e("ksb-chart-hit-short"),chartBars:e("ksb-chart-bars"),agentsList:e("ksb-agents-list"),externalList:e("ksb-external-list"),externalTitle:e("ksb-external-title"),externalValue:e("ksb-external-value"),externalSub:e("ksb-external-sub"),cliLock:e("ksb-cli-lock"),petCanvas:e("ksb-pet-canvas"),petStatus:e("ksb-pet-status"),petStatusText:e("ksb-pet-status-text"),petClock:e("ksb-pet-clock"),petClockNum:e("ksb-pet-clock-num"),petAmpm:e("ksb-pet-ampm"),petLabel:e("ksb-pet-label"),petTotal:e("ksb-pet-total"),petTotalText:e("ksb-pet-total-text"),petRefresh:e("ksb-pet-stat-refresh"),sparks:{input:e("ksb-input-spark"),output:e("ksb-output-spark"),cache:e("ksb-cache-spark"),speed:e("ksb-speed-spark"),duration:e("ksb-duration-spark")},quota:{"5h":{fill:e("ksb-5h-fill"),pace:e("ksb-5h-pace"),pct:e("ksb-5h-pct"),reset:e("ksb-5h-reset")},week:{label:e("ksb-week-label"),fill:e("ksb-week-fill"),pace:e("ksb-week-pace"),pct:e("ksb-week-pct"),reset:e("ksb-week-reset")},month:{fill:e("ksb-month-fill"),pace:e("ksb-month-pace"),pct:e("ksb-month-pct"),reset:e("ksb-month-reset")}}}}function Ya(e){if(!e)return!1;let t=document.getElementById("ksb-widget");return t?t.parentElement!==e&&e.appendChild(t):(t=Yr(),e.appendChild(t)),_n(),ds.observe(t),!0}function qs(e){o.els?.widget&&(o.els.widget.title=e||"")}function Qr(){try{return B.getItem(Wa)==="1"}catch{return!1}}function Ln(){let e=o.els?.widget;if(!e)return;let t=o.widgetConfig.orderMini.length>0;e.classList.toggle("ksb-mini",t&&Qr()),V(),L.onModeChange?.()}function Jr(){let e=o.els?.widget;if(!e||o.widgetConfig.orderMini.length===0)return;let t=!e.classList.contains("ksb-mini");try{B.setItem(Wa,t?"1":"0")}catch{}Ln(),qs(t?r("Mini 模式：点击下方区域展开"):r("Kimi Status 已连接"))}function Xr(e){W(e)&&(H||o.quotaAuthRequired||e.button!==0||e.target.closest(".ksb-edit-menu")||(Gt(),ct={x:e.clientX,y:e.clientY},Yt=setTimeout(()=>{Yt=null,ct=null,Vt=!0,Ga()},500)))}function Gt(){Yt&&clearTimeout(Yt),Yt=null,ct=null}function Ga(){if(!o.els?.widget)return;H=!0;let e=o.els.widget;e.classList.add("ksb-editing"),_n(),setTimeout(()=>{try{e.scrollIntoView({block:"nearest"})}catch{}},0),qs(r("编辑模式：拖拽模块排序，点 ≡ 配置，Esc 或点空白处完成")),document.addEventListener("pointerdown",Us,!0),document.addEventListener("keydown",Ws)}function Bs({restoreFocus:e=!1}={}){H=!1,Vt=!1,Rn(),ye=null,dt(),o.els?.widget?.classList.remove("ksb-editing"),_n(),e&&o.els?.widget?.focus?.(),qs(""),document.removeEventListener("pointerdown",Us,!0),document.removeEventListener("keydown",Ws)}function Va(){return H}function Us(e){o.els?.widget?.contains(e.target)||Bs()}function Ws(e){e.key==="Escape"&&(e.preventDefault(),Bs({restoreFocus:!0}))}function fe(e,t,n){return`<div class="ksb-menu-opts">${t.map(([a,i])=>Mn(e,a,i,String(n)===String(a))).join("")}</div>`}function Zr(e){if(e==="header"){let m=o.widgetConfig.modules.header;return`
      <div class="ksb-menu-label">${r("标题行")} · ${r("右侧数据")}</div>
      ${fe("stat",fs(),m.stat)}
      <div class="ksb-menu-label">${r("点击数据跳转")}</div>
      ${fe("dataLink",hs(),m.dataLink)}
    `}let t=o.widgetConfig.modules[e],n=e==="quotaWeek"&&o.quotaPeriod==="month"?"本月额度":Fs[e],s=e==="agents"?"":`<div class="ksb-menu-label">${r(n)} · ${r("宽度")}</div>
    ${fe("span",[[1,r("半宽")],[2,r("整宽")]],t.span)}`,a=e==="agents"?`<div class="ksb-menu-label">${r("显示代理")}</div>${tl()}`:"",i=e==="external"?`<div class="ksb-menu-label">${r("显示账户")}</div>${el()}`:"",l=e==="usageChart"?`<div class="ksb-menu-label">${r("统计范围")}</div>${fe("chartRange",[["day","24h"],["week","7d"],["month","30d"]],t.chartRange)}`:"",u=e.startsWith("quota")?`<div class="ksb-menu-label">${r("匀速参照线")}</div>${fe("pace",[[!0,r("显示")],[!1,r("隐藏")]],t.pace)}
      <div class="ksb-menu-label">${r("重置时间显示")}</div>${fe("resetFormat",[["countdown",r("倒计时")],["absolute",r("具体时间")]],t.resetFormat||"countdown")}`:"",d=e==="pet"?`<div class="ksb-menu-label">${r("右侧数据")}</div>${fe("stat",fs(),t.stat)}
      <div class="ksb-menu-label">${r("点击小球跳转")}</div>${fe("ballLink",hs(),t.ballLink||"none")}`:"",c=e==="pet"&&o.standaloneMode&&!L.disableCacheHint?`<div class="ksb-menu-label">${r("缓存提醒")}</div>${fe("cacheHint",[[!0,r("开启")],[!1,r("关闭")]],t.cacheHint===!0)}`:"",p=e==="pet"&&(!o.standaloneMode||L.enableSidebarTidyMenu)?`<div class="ksb-menu-label">${r("侧栏改造（去 logo 上移）")}</div>${fe("sidebarTidy",[[!0,r("开启")],[!1,r("关闭")]],o.standaloneMode?t.sidebarTidy===!0:t.sidebarTidy!==!1)}`:"";return`
    ${s}
    ${a}
    ${i}
    ${d}
    ${c}
    ${p}
    ${u}
    ${l}
  `}function el(){let e=o.widgetConfig.modules.external?.hiddenAccounts||[],t=(o.externalUnsupported||[]).map(s=>`<span class="ksb-menu-opt ksb-off" title="${M(s.reason||"")}">${M(s.id)} · ${r("不支持余额查询")}</span>`).join("");return!o.externalProviders.length&&!t?`<div class="ksb-menu-opts"><span class="ksb-menu-opt">${r("暂无已配置账户")}</span></div>`:`<div class="ksb-menu-opts">${o.externalProviders.map(s=>{let a=!e.includes(s.id),i=s.keyTail?`${M(s.name)} · ${M(s.keyTail)}`:M(s.name);return Mn("accountToggle",s.id,i,a)}).join("")}${t}</div>`}function tl(){let e=o.widgetConfig.modules.agents?.hiddenAgents||[];return`<div class="ksb-menu-opts">${o.sessionAgentOrder.map(n=>{let s=!e.includes(n),a=Ko(n),i=`${xt(n)}${a?` · ${M(a)}`:""}`;return Mn("agentToggle",n,i,s)}).join("")}</div>`}function Qa(e,t){dt(),ye=e;let n=o.els?.editMenu;if(!n)return;n.setAttribute("aria-label",`${r(Fs[e])} · ${r("模块设置")}`),n.style.left="0px",n.style.top="0px",n.innerHTML=Zr(e),n.hidden=!1;let s=o.els.widget.querySelector(`.ksb-module[data-module="${e}"] .ksb-module-badge`);if(s){s.setAttribute("aria-expanded","true");let a=o.els.widget.getBoundingClientRect(),i=s.getBoundingClientRect(),l=i.bottom-a.top+4;if(l+n.offsetHeight>a.height){let u=i.top-a.top-n.offsetHeight-4;n.style.top=`${Math.max(4,u)}px`}else n.style.top=`${Math.min(l,Math.max(4,a.height-n.offsetHeight-4))}px`;n.style.left=`${Math.max(0,Math.min(i.left-a.left,a.width-n.offsetWidth-4))}px`}qa(n,t)}function dt({restoreFocus:e=!1}={}){o.els?.editMenu&&(o.els.editMenu.hidden=!0);let t=ye&&o.els?.widget?.querySelector(`.ksb-module[data-module="${ye}"] .ksb-module-badge`);t?.setAttribute("aria-expanded","false"),e&&t?.focus?.()}function nl(e,t,n){let s=JSON.parse(JSON.stringify(o.widgetConfig));if(t==="dataLink")s.modules.header.dataLink=n;else if(t==="span")s.modules[e].span=Number(n)===2?2:1;else if(t==="pace")s.modules[e].pace=n==="true";else if(t==="resetFormat")s.modules[e].resetFormat=n==="absolute"?"absolute":"countdown";else if(t==="stat")s.modules[e].stat=n;else if(t==="ballLink")s.modules[e].ballLink=n;else if(t==="sidebarTidy")s.modules[e].sidebarTidy=n==="true";else if(t==="cacheHint")s.modules[e].cacheHint=n==="true";else if(t==="chartRange")s.modules[e].chartRange=n;else if(t==="agentToggle"){let a=Array.isArray(s.modules.agents.hiddenAgents)?[...s.modules.agents.hiddenAgents]:[],i=a.indexOf(n);i>=0?a.splice(i,1):a.push(n),s.modules.agents.hiddenAgents=a}else if(t==="accountToggle"){let a=Array.isArray(s.modules.external.hiddenAccounts)?[...s.modules.external.hiddenAccounts]:[],i=a.indexOf(n);i>=0?a.splice(i,1):a.push(n),s.modules.external.hiddenAccounts=a}if(Qt(s,{persist:!0}),t==="agentToggle"||t==="accountToggle"){Qa(e,{kind:t,value:n});return}dt({restoreFocus:!0}),ye=null}function sl(e,t){if(!W(e)||!H||e.button!==0||e.target.closest(".ksb-module-badge"))return;e.preventDefault();let n=t.getBoundingClientRect();E={el:t,origLeft:n.left,origTop:n.top,grabX:e.clientX-n.left,grabY:e.clientY-n.top,startX:e.clientX,startY:e.clientY,active:!1},document.addEventListener("pointermove",Xa),document.addEventListener("pointerup",En,{once:!0}),document.addEventListener("pointercancel",En,{once:!0})}function Ja(e){return[{key:"hidden",el:o.els.widget.querySelector(".ksb-region-hidden")},{key:"full",el:o.els.regionFull},{key:"mini",el:o.els.regionMini}].filter(n=>n.el).reduce((n,s)=>{let a=s.el.getBoundingClientRect(),i=e<a.top?a.top-e:e>a.bottom?e-a.bottom:0;return!n||i<n.distance?{...s,distance:i}:n},null)}function Xa(e){if(!E)return;if(!E.active){if(Math.hypot(e.clientX-E.startX,e.clientY-E.startY)<5)return;E.active=!0,E.el.classList.add("ksb-dragging"),dt()}E.el.style.transform=`translate(${e.clientX-E.grabX-E.origLeft}px, ${e.clientY-E.grabY-E.origTop}px)`;let t=Ja(e.clientY)?.key;t&&t!==E.zone&&(E.zone=t,E.el.classList.remove("ksb-drag-to-hidden","ksb-drag-to-full","ksb-drag-to-mini"),E.el.classList.add(`ksb-drag-to-${t}`))}function ol(e,t){let{el:n}=E,s=Ja(t)?.el;if(!s)return;let a=[...s.children].filter(i=>i!==n&&i.classList.contains("ksb-module"));for(let i=0;i<a.length;i++){let l=a[i],u=l.getBoundingClientRect();if(t<u.top-6){s.insertBefore(n,l);return}if(t>u.bottom+6)continue;if(e<u.left+u.width/2){s.insertBefore(n,l);return}let d=a[i+1];if((d?d.getBoundingClientRect().top:1/0)>u.top+u.height/2){let p=l.nextSibling;p!==n&&s.insertBefore(n,p);return}}s.appendChild(n)}function Rn(){document.removeEventListener("pointermove",Xa),document.removeEventListener("pointerup",En),document.removeEventListener("pointercancel",En),E&&(E.el.style.transform="",E.el.classList.remove("ksb-dragging","ksb-drag-to-hidden","ksb-drag-to-full","ksb-drag-to-mini"),E=null)}function En(e){if(!E){Rn();return}let{active:t}=E;t&&e&&ol(e.clientX,e.clientY),Rn(),t&&al()}function al(){let e=JSON.parse(JSON.stringify(o.widgetConfig)),t=n=>[...o.els.widget.querySelectorAll(`${n} .ksb-module`)].map(s=>s.dataset.module);e.orderFull=t(".ksb-region-full"),e.orderMini=t(".ksb-region-mini"),e.orderHidden=t(".ksb-region-hidden");for(let n of e.orderFull)e.modules[n].show="full";for(let n of e.orderMini)e.modules[n].show="mini";for(let n of e.orderHidden)e.modules[n].show="hidden";Qt(e,{persist:!0})}function Za(){H=!1,Vt=!1,ye=null,Is(),Gt(),Rn(),dt(),document.removeEventListener("pointerdown",Us,!0),document.removeEventListener("keydown",Ws),o.els?.widget?.classList.remove("ksb-editing"),o.els=null}function $n(e,t="main"){let n=e.stepId||e.uuid||"";return n?`${t}:${n}`:""}function ei(e){let t=e?.monthTotal??e?.monthCode;if(t?.usedRatio==null||t.usedRatio==="")return null;let n=Number(t.usedRatio);return!Number.isFinite(n)||n<0?null:{usedRatio:n,resetAt:typeof t?.resetAt=="string"?t.resetAt:null}}function il(e){return!!(e?.limit7d||e?.limit_7d||e?.limitWeek||e?.week||e?.usage)}function rl(e){return!!(ei(e)&&!il(e))}function ll(e){for(let s of[e?.limit7d,e?.limit_7d,e?.limitWeek,e?.week]){if(s?.usedRatio==null||s.usedRatio==="")continue;let a=Number(s.usedRatio);if(!(!Number.isFinite(a)||a<0))return{usedRatio:a,resetAt:typeof s?.resetAt=="string"?s.resetAt:null}}let t=e?.usage,n=Ho(t);return n==null?null:{usedRatio:n/100,resetAt:typeof t?.resetTime=="string"?t.resetTime:null}}function ti(e){if(rl(e))return{period:"month",...ei(e)};let t=ll(e);return t?{period:"week",...t}:null}var ni=2,si=`kcm.daily.v${ni}`,oi=`kcm.daily.v${ni-1}`,ul=90,cl=2e3,ae=null,pt=null,Ks=0;function dl(e=new Date){let t=n=>String(n).padStart(2,"0");return`${e.getFullYear()}-${t(e.getMonth()+1)}-${t(e.getDate())}`}function js(){try{return B||null}catch{return null}}function pl(e){let t={};for(let[n,s]of Object.entries(e||{})){if(!s||typeof s!="object")continue;let a=Number(s.cacheRead)||0;t[n]={input:(Number(s.input)||0)+a,output:Number(s.output)||0,cacheRead:a}}return t}function zs(){if(ae)return ae;ae={};let e=js();if(!e)return ae;try{let t=JSON.parse(e.getItem(si)||"null");if(t&&typeof t=="object")return ae=t,ae}catch{}try{let t=JSON.parse(e.getItem(oi)||"null");t&&typeof t=="object"&&(ae=pl(t),ai())}catch{ae={}}return ae}function ai(){pt||!js()||(pt=setTimeout(()=>{pt=null;let e=js();if(e)try{e.setItem(si,JSON.stringify(ae||{})),e.removeItem?.(oi)}catch{}},cl))}function ii(){ae=null,Ks+=1,pt&&clearTimeout(pt),pt=null}function ri(){return Ks}function li(e,t=!1){let n=xe(e);if(!P(n)&&!n.outputTokens)return;let s=zs(),a=dl(),i=s[a]||(s[a]=Ve());ns(i,n),t&&ns(i.sub||(i.sub=Ve()),n);let l=Object.keys(s).sort();for(;l.length>ul;)delete s[l.shift()];Ks+=1,ai()}function ui(e){let t={};for(let[n,s]of Object.entries(e||{}))s&&typeof s=="object"&&(t[n]={...s});for(let[n,s]of Object.entries(zs())){if(!s||typeof s!="object")continue;let a=t[n]||Ve(),i={...Ve(),...a,...s,input:Math.max(Number(a.input)||0,Number(s.input)||0),output:Math.max(Number(a.output)||0,Number(s.output)||0),cacheRead:Math.max(Number(a.cacheRead)||0,Number(s.cacheRead)||0)};(a.sub||s.sub)&&(i.sub={...Ve(),...a.sub||{},...s.sub||{},input:Math.max(Number(a.sub?.input)||0,Number(s.sub?.input)||0),output:Math.max(Number(a.sub?.output)||0,Number(s.sub?.output)||0),cacheRead:Math.max(Number(a.sub?.cacheRead)||0,Number(s.sub?.cacheRead)||0)}),t[n]=i}return t}function ci(){return Object.keys(zs()).length>0}function di(e){return!Number.isFinite(e)||e<0?"idle":e>=174e4&&e<18e5?"warn":"idle"}function pi(e){return Number.isInteger(e)&&e>=25&&e<18e5/6e4}function fi(e){let t=Math.max(0,Math.ceil(Number(e)/1e3)),n=Math.floor(t/60),s=t%60;return`${n}:${String(s).padStart(2,"0")}`}function hi(e){let t=String(e||"").trim().match(/(\d+)\s*(?:minutes?|min|m|分钟|分)(?:前|\s*ago)?$/i);return t?Number(t[1]):null}function mi(){return o.widgetConfig?.modules?.pet?.cacheHint===!0}function hl(){return o.widgetConfig?.modules?.pet?.show!=="hidden"&&!!(o.els?.petLabel&&o.els?.petTotalText&&o.els?.petCanvas)}function ml(){return o.metrics?.agentStatus==="idle"&&!o.quotaAuthRequired}function bl(){return o.widgetConfig?.modules?.pet?.span!==2}function gl(){o.els?.petCanvas?.classList.remove("ksb-cache-hot"),o.els?.petTotal?.classList.remove("ksb-cache-state","ksb-cache-warn"),o.els?.petStatus?.classList.remove("ksb-cache-warn")}function Dn(){o.cacheHint.painted&&(o.cacheHint.painted=!1,o.els?.petRefresh?.classList.remove("ksb-cache-hide-refresh"),gl(),o.els?.petAmpm&&(o.els.petAmpm.hidden=!1),Lt(),Cn(o.metrics?.agentStatus||"idle"),Ee())}function kl(e){let t=o.els;if(!t?.petLabel||!t?.petTotalText||!t?.petStatusText||!t?.petClock||!t?.petClockNum)return;let n=Math.max(0,e-o.cacheHint.lastTouchAt);t.petLabel.textContent=r("对话缓存"),t.petTotalText.textContent=r(bl()?"将过期":"即将过期"),t.petStatusText.textContent=r("预估剩余"),t.petClockNum.textContent=fi(18e5-n),t.petClock.hidden=!1,t.petRefresh&&!t.petRefresh.hidden&&t.petRefresh.classList.add("ksb-cache-hide-refresh"),t.petAmpm&&(t.petAmpm.textContent="",t.petAmpm.hidden=!0),t.petCanvas?.classList.add("ksb-cache-hot"),t.petTotal?.classList.add("ksb-cache-state","ksb-cache-warn"),t.petStatus?.classList.add("ksb-cache-warn"),o.cacheHint.painted=!0}function yl(){for(let e of document.querySelectorAll(".ksb-cache-idle-warn"))e.classList.remove("ksb-cache-idle-warn");if(mi())for(let e of document.querySelectorAll("[data-session-id]"))for(let t of e.querySelectorAll("span, time, div, small")){if(t.children.length||t.closest(".t"))continue;let n=(t.textContent||"").trim();if(!n||n.length>16)continue;let s=hi(n);pi(s)&&t.classList.add("ksb-cache-idle-warn")}}function Sl(){if(yl(),!mi()||!hl()){o.cacheHint.stage="idle",Dn();return}let e=Date.now(),t=o.cacheHint.lastTouchAt>0?e-o.cacheHint.lastTouchAt:-1,n=di(t);if(!(n!=="idle"&&ml())){o.cacheHint.stage="idle",Dn();return}o.cacheHint.stage=n,kl(e)}function Ys(e){o.cacheHint.lastTouchAt=Number.isFinite(e)&&e>0?e:Date.now(),o.cacheHint.stage="idle",Dn()}function Gs(e){o.cacheHint.lastTouchAt=Number.isFinite(e)&&e>0?e:0,o.cacheHint.stage="idle",Dn(),Sl()}var wl=1500,en="panel",_e=en,Bn="",mt={},Vs=()=>{},we=0,ie=new Set,Tl=500,{metrics:$,sessionSamples:Zt,turnDurations:Qs,agentTotals:Nn,sessionAgentOrder:Js}=o,vl=30,Te=new Map,oo=0,Ue=0,We=0,he=null,bt="thinking";function Ti(){return _e}function Se(e){if(bt=e,Ue>0||Date.now()<We){N("executing");return}N(e)}function In(){Ue=0,We=0,bt="thinking",he&&clearTimeout(he),he=null}function xl(){Ue+=1,We=Math.max(We,Date.now()+wl),he&&clearTimeout(he),he=null,N("executing")}function Al(){if(Ue=Math.max(0,Ue-1),Ue>0){N("executing");return}let e=We-Date.now();if(e<=0){We=0,N(bt);return}he&&clearTimeout(he),he=setTimeout(()=>{he=null,We=0,Ue===0&&N(bt)},e)}function Jt(e,t){let n=e.agent_id??t.agent_id??t.agentId??t.subagentId;return!!n&&n!=="main"}function bi(e,t){return e.agent_id??t.agent_id??t.agentId??t.subagentId??"main"}function Pn(e){e&&(ie.delete(e),ie.add(e),ie.size>Tl&&ie.delete(ie.values().next().value))}function gi(e,t,{skipDailyAccumulate:n=!1}={}){let s=$n(e,t);if(s&&ie.has(s))return;let a=xe(e.usage||e.token_usage);o.metrics.inputTokens+=a.inputTokens,o.metrics.outputTokens+=a.outputTokens,o.metrics.cacheReadTokens+=a.cacheReadTokens,o.metrics.cacheCreationTokens+=a.cacheCreationTokens,!n&&!o.standaloneMode&&li(a,t!=="main"),Go(t,e.model||e.modelAlias,a),bn(e,t),Pn(s),se()}function Cl(e,t){Je(t);let n=e.model||e.modelAlias;typeof n=="string"&&n.trim()&&(o.agentModelHint[t]=n.trim())}function Ml(e){let t=e.status||e.agent_status;if(t==="idle"||t==="waiting"){Se("idle");return}o.petTurnActive&&(t==="thinking"||t==="processing"||t==="running"||t==="working")&&Se("thinking")}function Rl(e){if(!e||typeof e!="object"||e.session_id&&e.session_id!==_e)return;let t=e.payload&&typeof e.payload=="object"?e.payload:e,n=Number(e.seq),s=Number.isFinite(n);if(e.kcmReplay===!0){if(e.type==="turn.step.completed"){let a=bi(e,t);if(e.kcmReplayHistory===!0){Cl(t,a);let i=$n(t,a);i&&!ie.has(i)?(bn(t,a),Pn(i)):!i&&Zt.length===0&&bn(t,a)}else(!s||n>we)&&!ie.has($n(t,a))&&gi(t,a,{skipDailyAccumulate:e.kcmSkipDaily===!0});s&&(we=Math.max(we,n))}else if(e.type==="turn.ended"||e.type==="turn.completed"){let a=Number(t.durationMs??t.duration_ms??t.duration);Number.isFinite(a)&&a>0&&as(a)}se();return}switch(e.type){case"turn.started":Ys(yi(e)),In(),Ds(),N("thinking");break;case"turn.step.started":Jt(e,t)||Ys(yi(e)),Se(Jt(e,t)?"subagent":"thinking");break;case"turn.step.completed":{let a=bi(e,t);(!s||e.volatile===!0||n>we)&&(gi(t,a),s&&e.volatile!==!0&&(we=n)),Se(Jt(e,t)?"subagent":"thinking");break}case"thinking.delta":!Jt(e,t)&&bt!=="thinking"&&Se("thinking");break;case"assistant.delta":!Jt(e,t)&&bt!=="replying"&&Se("replying");break;case"subagent.spawned":case"subagent.started":case"subagent.suspended":{let a=t.subagentId??t.agentId;a&&(Je(String(a)),o.activeSubagents.add(String(a))),Se("subagent");break}case"subagent.completed":case"subagent.failed":{let a=t.subagentId??t.agentId;a&&o.activeSubagents.delete(String(a)),Se("thinking");break}case"tool.call.started":xl();break;case"tool.result":Al();break;case"turn.ended":case"turn.completed":{let a=Number(t.durationMs??t.duration_ms??t.duration);Number.isFinite(a)&&a>0&&as(a),In(),N("idle"),Qo(),Pa(),se();break}case"event.session.work_changed":{let a=!!(t.busy||t.main_turn_active);if(a&&!o.petTurnActive)break;Se(a?"thinking":"idle");break}case"agent.status.updated":Ml(t);break;case"error":t?.code==="provider.rate_limit"&&N("ratelimit");break;default:break}}var Xt=0;function El(e){let t=e.quota||{},n=e.clearWindows===!0,s=t.limit5h||t["5h"];if(s){let i=Number(s.usedRatio);Number.isFinite(i)&&Rt("5h",i*100),tt("5h",ss(s.resetAt))}else(n||t.limit5h===null||t["5h"]===null)&&$t("5h");let a=ti(t);if(a?(o.quotaPeriod=a.period,Rt("week",a.usedRatio*100),tt("week",ss(a.resetAt))):(n||t.limit7d===null||t.monthTotal===null||t.monthCode===null)&&(o.quotaPeriod="week",$t("week"),$t("month")),e.extraUsage){Xt=Date.now(),Oe(e.extraUsage);return}if(t.wallet===null)Xt=0,Oe(null);else if("wallet"in t){let i=Date.parse(e.walletFetchedAt||"")||0;(!Xt||i>Xt)&&Oe(t.wallet,e.walletFetchedAt)}}var ht={},On=!1;function _l(e){e.daily&&typeof e.daily=="object"&&(ht=e.daily,On=e.authoritative===!0),e.hourly&&typeof e.hourly=="object"&&(o.usageHourlyCache=e.hourly),o.cliSessionSummary=e.sessions&&typeof e.sessions=="object"?e.sessions:{},o.secondaryModelName=typeof e.secondaryModel=="string"?e.secondaryModel:"",o.cliUsageConnected=e.connected!==!1;try{mt={...mt,usageDailyOk:!0}}catch{}vi(),$.inputTokens+$.outputTokens+$.cacheReadTokens===0&&ao(_e)&&se()}function ao(e,{agentsOnly:t=!1}={}){let n=o.cliSessionSummary?.[e];if(!n||typeof n!="object")return!1;t||($.inputTokens=Math.max(0,x(n.input)-x(n.cacheRead)),$.outputTokens=x(n.output),$.cacheReadTokens=x(n.cacheRead),$.cacheCreationTokens=0);let s=n.agents&&typeof n.agents=="object"?n.agents:{},a=Object.keys(s).sort((i,l)=>i==="main"?-1:l==="main"?1:(s[i]?.firstAt||0)-(s[l]?.firstAt||0));for(let i of a.length?a:["main"])Yo(i,s[i]?.models);return!0}var Xs=null,Zs=null,eo=-1,to="";function vi(){let e=On?-1:ri(),t=un(new Date);if(Xs===ht&&Zs===o.usageHourlyCache&&eo===e&&to===t)return;let n=On?ht:ui(ht);o.usageDailyCache=n,Object.keys(n).length>0&&(o.cliUsageConnected=!0),Et(),ps(),_t(),Xs=ht,Zs=o.usageHourlyCache,eo=e,to=t}function ki(e){let t=e?.usage;if(!t||typeof t!="object")return null;let n=xe(t);return P(n)+n.outputTokens>0?n:null}function Ll(e){if(!e||e===en)return;let t=JSON.stringify([Bn,e]);for(Te.delete(t),Te.set(t,{seenSteps:[...ie],lastUsageSeq:we,inputTokens:$.inputTokens,outputTokens:$.outputTokens,cacheReadTokens:$.cacheReadTokens,cacheCreationTokens:$.cacheCreationTokens,lastDuration:$.lastDuration,agentStatus:$.agentStatus,petStatusSince:Ma(),sessionSamples:Zt.slice(),turnDurations:Qs.slice(),agentTotals:JSON.parse(JSON.stringify(Nn)),agentModels:JSON.parse(JSON.stringify(o.agentModels)),agentModelHint:{...o.agentModelHint},sessionAgentOrder:Js.slice()});Te.size>vl;)Te.delete(Te.keys().next().value)}function $l(e){let t=JSON.stringify([Bn,e]),n=Te.get(t);if(!n)return!1;Te.delete(t),Te.set(t,n),we=n.lastUsageSeq;for(let s of n.seenSteps)Pn(s);$.inputTokens=n.inputTokens,$.outputTokens=n.outputTokens,$.cacheReadTokens=n.cacheReadTokens,$.cacheCreationTokens=n.cacheCreationTokens,$.lastDuration=n.lastDuration,$.agentStatus=n.agentStatus,Zt.length=0,Zt.push(...n.sessionSamples);for(let s of Zt)s.stepId&&Pn(`${s.agentId||"main"}:${s.stepId}`);return Qs.length=0,Qs.push(...n.turnDurations),Object.keys(Nn).forEach(s=>delete Nn[s]),Object.assign(Nn,n.agentTotals),Object.keys(o.agentModels).forEach(s=>delete o.agentModels[s]),Object.assign(o.agentModels,n.agentModels||{}),Object.keys(o.agentModelHint).forEach(s=>delete o.agentModelHint[s]),Object.assign(o.agentModelHint,n.agentModelHint||{}),Js.length=0,Js.push(...n.sessionAgentOrder),oo=n.petStatusSince,!0}function yi(e){let t=Date.parse(e?.timestamp||"");if(Number.isFinite(t)&&t>0)return t;let n=Number(e?.time);return Number.isFinite(n)&&n>0?n:Date.now()}function Si(e,t){if(o.metrics.inputTokens=t.inputTokens,o.metrics.outputTokens=t.outputTokens,o.metrics.cacheReadTokens=t.cacheReadTokens,o.metrics.cacheCreationTokens=t.cacheCreationTokens,!ao(e,{agentsOnly:!0})){Je("main");let n=o.agentTotals.main;n.inputTokens=t.inputTokens,n.outputTokens=t.outputTokens,n.cacheReadTokens=t.cacheReadTokens,n.cacheCreationTokens=t.cacheCreationTokens}}function Dl(e){let t=typeof e.sid=="string"?e.sid:"";if(!t)return;if(t===_e){let i=ki(e.snapshot),l=P($)+$.outputTokens+$.cacheCreationTokens===0;i&&l&&(Si(t,i),se());let u=Date.parse(e.snapshot?.updatedAt||"")||0;u&&Gs(u),e.snapshot?.busy===!1?N("idle"):e.snapshot?.busy===!0&&!o.petTurnActive&&N("thinking");return}Ll(_e),_e=t,we=0,ie.clear(),Gs(Date.parse(e.snapshot?.updatedAt||"")||0),In(),jt(),Ze(),is();let n=$l(t),s=ki(e.snapshot);s?Si(t,s):n||ao(t);let a=typeof e.snapshot?.busy=="boolean"?e.snapshot.busy?"thinking":"idle":n?o.metrics.agentStatus:"idle";e.snapshot?.busy===!0&&Ds(),N(a),n&&ce.includes(a)&&(Ra(oo),Ee()),se(),_t()}function Nl(e){o.externalProviders=Array.isArray(e.providers)?e.providers:[],o.externalUnsupported=Array.isArray(e.unsupported)?e.unsupported:[],et()}function Il(e){if(!(!e||typeof e!="object")){if(e.v!=null&&e.v!==1){console.warn("[Kimi Status] 忽略未知版本的推送消息",e);return}switch(e.type){case"quota":El(e);break;case"event":Rl(e.event);break;case"usageDaily":_l(e);break;case"account":Bn=JSON.stringify([e.accountId,e.generation]),ro(),ha(),et(),vi(),se();break;case"external":Nl(e);break;case"petConfig":Fa(e.config);break;case"session":Dl(e);break;default:break}}}function xi(e){try{Il(e)}catch(t){console.error("[Kimi Status] 推送消息处理失败",e?.type,t);try{mt={...mt,dispatchError:`${e?.type}: ${t?.message||t}`}}catch{}}}var tn=!1,Hn=[];function Fn(e){tn?xi(e):Hn.push(e)}function Ai(){ro(),"__kcm"in globalThis||(Vs=St("__kcm",{push(e){_e===en&&e?.type==="event"?Fn({...e,event:{...e.event,session_id:en}}):Fn(e)}}))}function Ci(){if(!tn)for(tn=!0;Hn.length;)xi(Hn.shift())}var ft=0,no=null,so="";function wi(){if(typeof document<"u"&&document.hidden===!0)return;let e=mt||{},t=String(e.wsState||""),n=e.kapKnown===!1||t.startsWith("closed")||t==="等kap源";n&&!ft&&(ft=Date.now()),n||(ft=0);let s=Xo({dispatchError:e.dispatchError,connected:o.cliUsageConnected,usageDailyOk:e.usageDailyOk,hasAccum:ci(),fileState:e.fileState,kapKnown:e.kapKnown,wsState:e.wsState,connectingMs:ft?Date.now()-ft:0});o.statusLevel=s;let a=document.getElementById("ksb-status-sentence");if(a&&s!=="ok"){let i=r(Jo[s]);(a!==no||i!==so)&&(a.textContent=i,no=a,so=i)}}var re=null,qn=!1;function io(){re&&clearInterval(re),re=null,!qn&&(wi(),re=setInterval(wi,1e3))}function Mi(e){let t=!!e;if(t!==qn){if(qn=t,t){re&&clearInterval(re),re=null;return}tn&&!re&&io()}}function ro(){ft=0,no=null,so="",Xt=0,In(),jt(),Ze(),ie.clear(),Te.clear(),we=0,_e=en,oo=0,mt={},ht={},On=o.standaloneMode,Xs=null,Zs=null,eo=-1,to="",o.usageDailyCache={},o.usageHourlyCache={},o.cliSessionSummary={},o.cliUsageConnected=!1,o.secondaryModelName="",o.externalProviders=[],o.externalUnsupported=[],o.lastWallet=null,o.lastWalletFetchedAt="",o.lastQuotaPct={"5h":null,week:null,month:null},o.quotaResetAt={"5h":null,week:null,month:null},o.quotaPeriod="week",ii(),is()}function Ri(){re&&clearInterval(re),re=null,qn=!1,Hn.length=0,tn=!1,Bn="",ro(),Vs(),Vs=()=>{}}function v(e){if(e==null||e===""||typeof e=="boolean")return null;let t=Number(e);return Number.isFinite(t)?t:null}function Pl(e,t,n){let s=v(e?.output)||0,a=v(e?.decodeMs)||0;return{v:1,type:"event",sessionId:t,event:{type:"turn.step.completed",session_id:t,agent_id:e?.agent||"main",seq:n,kcmReplay:!0,kcmSkipDaily:!0,payload:{stepId:e?.stepId||"",model:e?.model||"",usage:{inputOther:v(e?.inputOther)||0,inputCacheRead:v(e?.inputCacheRead)||0,inputCacheCreation:v(e?.inputCacheCreation)||0,output:s},llmTiming:a>0?{llmServerDecodeMs:a}:void 0}}}}function Ei(e){return{input:(v(e.inputOther)||0)+(v(e.inputCacheRead)||0)+(v(e.inputCacheCreation)||0),output:v(e.output)||0,cacheRead:v(e.inputCacheRead)||0}}function _i(e,t=!1){let n={},s={},a=e?.unit==="hour"?"hour":"day",i=Array.isArray(e?.points)?e.points:[],l=(d,c)=>{if(d.input+=c.input,d.output+=c.output,d.cacheRead+=c.cacheRead,c.sub){let p=d.sub||(d.sub={input:0,output:0,cacheRead:0});p.input+=c.sub.input,p.output+=c.sub.output,p.cacheRead+=c.sub.cacheRead}},u=(d,c,p)=>{let m=d[c]||{input:0,output:0,cacheRead:0};l(m,p),d[c]=m};for(let d of i){let c=d?.totals;if(!c)continue;let p=Ei(c);d.sub&&(p.sub=Ei(d.sub));let m=Ol(d.bucket,a,t);if(!m)continue;let{day:g,hour:T}=m;u(n,g,p),a==="hour"&&u(s,T,p)}return{daily:n,hourly:s}}var uo=e=>String(e).padStart(2,"0"),Di=e=>`${e.getFullYear()}-${uo(e.getMonth()+1)}-${uo(e.getDate())}`;function Ol(e,t,n){if(typeof e!="string")return null;let s=/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?)?$/.exec(e);if(s&&t==="hour"==!!s[2]){let l=new Date(`${s[1]}T00:00:00Z`);if(Number.isNaN(+l)||l.toISOString().slice(0,10)!==s[1]||Number(s[2])>23)return null;if(t!=="hour"||!n)return{day:s[1],hour:`${s[1]}T${s[2]}`};e+="Z"}if(t!=="hour"||!/(?:Z|[+-]\d{2}:?\d{2})$/.test(e))return null;let a=new Date(e);if(Number.isNaN(+a))return null;let i=Di(a);return{day:i,hour:`${i}T${uo(a.getHours())}`}}function Hl(e){let t=String(e||"").trim().toUpperCase();return t==="CNY"||t==="RMB"||t==="CENTS"?"¥":t==="USD"?"$":t==="EUR"?"€":t==="GBP"?"£":e||"¥"}function Li(e,t){for(let n of Array.isArray(e)?e:[])if(t.includes(n?.label)&&v(n?.amount)!=null)return v(n.amount);return 0}function Fl(e){let t=[],n=[];for(let s of Array.isArray(e?.cards)?e.cards:[]){if(!s?.providerId)continue;if(s.status==="unsupported"||s?.status==="not_configured"){let g=s.status==="not_configured"?"未配置 API Key":Array.isArray(s?.notes)&&s.notes[0]||""||s?.errorReason||"";n.push({id:s.providerId,name:s.providerName,reason:g});continue}let a=Array.isArray(s?.records)?s.records:[],i=s.errorReason||s.staleReason||(["stale","error","not_read"].includes(s.status)?"余额尚未更新":""),l=a.filter(g=>(g?.kind==="coding_plan"||g?.kind==="windows")&&v(g.used)!=null&&v(g.limit)>0).map(g=>({label:g.windowLabel||"",pct:Math.min(100,Math.max(0,v(g.used)/v(g.limit)*100)),resetAt:g.resetAt||""})),u=a.find(g=>(g?.kind==="api_balance"||g?.kind==="balance")&&v(g.remaining)!=null),d=u?.unit==="cents",c=u?Hl(u.unit):"",p=u?v(u.remaining):null,m=Date.parse(s?.lastSuccessfulAt||s?.observedAt||"");t.push({id:s.providerId,name:s.providerName,keyTail:s.accountTag||"",kind:u?"balance":"plan",total:p==null?0:d?p/100:p,granted:Li(s?.parts,["赠金","代金券"]),paid:Li(s?.parts,["充值","现金"]),currency:c,windows:l,plan:s.plan||"",consoleUrl:s.consoleUrl||s.officialPage||"",error:i,fetchedAt:Number.isFinite(m)&&m>0?m:0})}return{providers:t,unsupported:n}}function ql(e){let t=e?.kimiCode,n={};for(let i of Array.isArray(t?.windows)?t.windows:[]){let l=v(i?.usedRatio);if(l==null)continue;let u={usedRatio:Math.min(1,Math.max(0,l)),resetAt:i?.resetAt||""},d=String(i?.key||"").toLowerCase();d.includes("5h")||d.includes("five")?n.limit5h=u:d.includes("week")||d.includes("7d")?n.limit7d=u:d.includes("month")&&(n[Ni(d)]=u)}let s=t?.wallet,a="";if(s&&(v(s.balanceCents)!=null||typeof s.monthlyChargeLimitEnabled=="boolean"||v(s.monthlyChargeLimitCents)!=null)){let i={balanceCents:v(s.balanceCents)??0,totalCents:v(s.totalCents),currency:s.currency||"CNY"};v(s.monthlyChargeLimitCents)!=null&&(i.monthlyChargeLimitCents=v(s.monthlyChargeLimitCents)),v(s.monthlyUsedCents)!=null&&(i.monthlyUsedCents=v(s.monthlyUsedCents)),typeof s.monthlyChargeLimitEnabled=="boolean"&&(i.monthlyChargeLimitEnabled=s.monthlyChargeLimitEnabled),n.wallet=i,a=t?.observedAt||""}return{quota:n,walletFetchedAt:a}}function Ni(e){return String(e||"").toLowerCase().includes("code")?"monthCode":"monthTotal"}function Bl(e){let t={};if(!["AVAILABLE","EXHAUSTED"].includes(e.quota?.state))return t;for(let[n,s]of Object.entries(e.quota?.value?.quota?.usages||{})){let a=v(s?.usedRatio);if(a==null)continue;let i=n.toLowerCase(),l=i.includes("5h")||i.includes("five")?"limit5h":i.includes("week")||i.includes("7d")?"limit7d":i.includes("month")?Ni(i):n;t[l]={usedRatio:Math.min(1,Math.max(0,a)),resetAt:s.resetAt||""}}return t}var je="panel",Ul=30,$i=500,lo=e=>e==="turn.ended"||e==="turn.completed";function Ii(e,t,n,s=()=>!0){let a=!1,i=!1,l,u=[],d,c,p=!1,m="",g=0,T=je,S=0,_={},h={},k,R="",I={},F,K=new Map,Ke=new Map,me=(f,b={})=>t({v:1,type:f,...b}),Le=()=>!a&&!i;function C(f,b){let y=JSON.stringify(b);return Ke.get(f)===y?!1:(Ke.set(f,y),!0)}function D(f){let b=JSON.stringify([m,g,f]),y=K.get(b)||{events:[],busy:void 0,updatedAt:"",steps:new Set};return K.delete(b),K.set(b,y),K.size>Ul&&K.delete(K.keys().next().value),y}function q(f,b,{replay:y=!1}={}){let w=y?{...f,session_id:b,seq:++S,kcmReplay:!0}:{...f,session_id:b,seq:++S};me("event",{sessionId:b,event:w})}function be(f,b,{replay:y=!1}={}){if(Le()){for(let w of b.events)q(w,f,{replay:y});b.events.length=0}}function ze(f){if(f===T)return;T=f;let b=D(f);b.steps.clear(),me("session",{sid:f,snapshot:{busy:b.busy,updatedAt:b.updatedAt}}),be(f,b,{replay:!0})}function Un(f,b){let y=D(b);for(let w of f){if(!w?.stepId)continue;let Q=JSON.stringify([w.agent||"main",w.stepId]);y.steps.has(Q)||(y.steps.add(Q),y.steps.size>$i&&y.steps.delete(y.steps.values().next().value),t(Pl(w,b,++S)))}}async function $e(f,b,y){let w=new AbortController,Q=()=>w.abort();f.signal.addEventListener("abort",Q,{once:!0});let z=setTimeout(Q,b==="quota.balances"?3e4:12e3),J=new Promise(te=>w.signal.addEventListener("abort",()=>te(null),{once:!0}));try{return await Promise.race([e.core.request(b,y,{signal:w.signal}),J])}catch(te){return f.signal.aborted||e.log("warn",`${b} 读取失败：${te?.message||te}`),null}finally{clearTimeout(z),f.signal.removeEventListener("abort",Q)}}function Wn({clearWindows:f=!1}={}){let b={..._,...h},y=f?{quota:b,walletFetchedAt:k,clearWindows:!0}:{quota:b,walletFetchedAt:k};(f||Object.keys(b).length)&&C("quota",y)&&me("quota",y)}function Oi(f,b){let y=f?_i(f,f.range==="24h"&&!f.timeBasis):null,w={};if(b&&(I=_i(b).daily),b||y){let Q=Di(new Date),z=y?.daily[Q],J=z?{...I,[Q]:z}:I;C("history.daily",J)&&Object.assign(w,{daily:J,authoritative:!0})}y&&C("history.hourly",y.hourly)&&(w.hourly=y.hourly),Object.keys(w).length&&me("usageDaily",{...w,connected:!0})}function Hi(){clearTimeout(l),Le()&&(l=setTimeout(()=>yt(),6e4))}function kt(){if(!Le())return Promise.resolve(null);if(d)return d.promise;clearTimeout(l);let f=new AbortController;d=f;let b=T,y=b!==je;return f.promise=Promise.all([$e(f,"cache.summary"),$e(f,"cache.history",{range:"24h"}),$e(f,"cache.history",{range:"30d"}),y?$e(f,"cache.turns",{id:b,limit:120}):null]).then(([w,Q,z,J])=>{if(f.signal.aborted)return null;let te=w?.quota?.state,nn=te==="AVAILABLE"?"available":te==="EXHAUSTED"?"exhausted":"unknown";R=w?.quota?.value?.observedAt||w?.generatedAt||R;let fo={status:nn,observedAt:R};C("status",fo)&&me("status",fo);let Kn=!1;if(w){let zn=Bl(w),qi=!!(w.quota?.value?.quota?.usages&&typeof w.quota.value.quota.usages=="object"),Bi=Object.keys(_).length>0;_=zn;for(let sn of Object.keys(zn))delete h[sn];if(qi){for(let sn of["limit5h","limit7d","monthTotal","monthCode"])sn in zn||delete h[sn];Kn=!0}else Bi&&!["AVAILABLE","EXHAUSTED"].includes(te)&&(Kn=!0)}return Oi(Q,z),Array.isArray(J)&&Un(J,b),Wn({clearWindows:Kn}),!0}).finally(()=>{d===f&&(d=void 0,p?(p=!1,kt()):Hi())}),f.promise}function co({replace:f=!1}={}){if(!Le()||!s())return Promise.resolve(null);if(c&&!f)return c.promise;c?.abort();let b=new AbortController;return c=b,b.promise=$e(b,"quota.balances",{refresh:!0}).then(y=>{if(b.signal.aborted)return null;let w=y?.cards;if(y?.readError||(!y||w!=null&&!Array.isArray(w)?"供应商余额查询失败":""))return Wn(),null;let z=ql(y),J=y.kimiCode?.status,te=J==="not_configured"||Array.isArray(y.kimiCode?.windows);!J||J==="ok"||J==="not_configured"?(te&&(_={}),h={...z.quota,wallet:z.quota.wallet??null},k=z.walletFetchedAt||void 0):z.quota.wallet&&(h={...h,...z.quota},k=z.walletFetchedAt||k),Wn({clearWindows:te});let nn=Fl(y);return C("external",nn)&&me("external",nn),!0}).finally(()=>{c===b&&(c=void 0)}),b.promise}function yt(){return Promise.all([kt(),co()])}function po(){d?.abort(),d=void 0,p=!1}function jn(){clearTimeout(l),u.forEach(clearTimeout),u=[],po(),c?.abort(),c=void 0}function Fi(f){if(a||!f||typeof f.type!="string"||f.origin?.kind==="keepalive_probe"||f.payload?.origin?.kind==="keepalive_probe")return;let b=f.session_id||T,y=D(b);if(y.updatedAt=f.timestamp||y.updatedAt,f.type==="turn.started"&&(y.busy=!0),lo(f.type)&&(y.busy=!1),b!==T||!Le()){y.events.push(f),y.events.length>$i&&y.events.shift();return}q(f,b),lo(f.type)&&(d?p=!0:kt(),u.forEach(clearTimeout),u=[600,5600].map(w=>setTimeout(()=>{b===T&&kt()},w)))}return{start(){return ze(n()||je),yt()},refreshBalance:co,refresh:yt,syncSession(f=n()){return a||(f||je)===T?Promise.resolve(null):(po(),u.forEach(clearTimeout),u=[],ze(f||je),kt())},setPaused(f){if(!(a||i===f))if(i=f,i)jn();else{let b=D(T),y=b.busy===!1&&b.events.some(w=>lo(w.type));be(T,b,{replay:b.busy===!1}),y&&q({type:"event.session.work_changed",payload:{busy:!1}},T),yt()}},syncBalanceDemand(){s()||(c?.abort(),c=void 0)},resetForAccountSwitch(f=""){return a||f&&m===f?Promise.resolve(null):(jn(),m=f,g+=1,K.clear(),Ke.clear(),T=je,S=0,_={},h={},k=void 0,R="",I={},me("account",{accountId:m,generation:g}),ze(n()||je),yt())},watchActivity(){return F??=e.events.on("activity",Fi),F},dispose(){a=!0,jn(),K.clear()}}}var Wl=Symbol.for("ekdp.sidebar-tidy.v1");function Pi(e){let t=!1,n=null,s=!1;return{sync(a){let i=!!a;if(i===t)return;t=i,n?.(),n=null;let l=globalThis[Wl];if(typeof l?.sync!="function"){i&&!s&&(s=!0,e?.());return}n=l.sync("monitor",i)},dispose(){n?.(),n=null,t=!1}}}var gt={version:3,modules:{header:{show:"hidden",span:2,stat:"balance",dataLink:"subscription"},input:{show:"full",span:1},cache:{show:"full",span:1},output:{show:"full",span:1},speed:{show:"full",span:1},duration:{show:"hidden",span:2},quota5h:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},quotaWeek:{show:"mini",span:1,pace:!0,resetFormat:"countdown"},usageChart:{show:"hidden",span:2,chartRange:"week"},pet:{show:"mini",span:2,stat:"daily",sidebarTidy:!1,ballLink:"subscription"},agents:{show:"hidden",span:2,hiddenAgents:[]},external:{show:"full",span:2,hiddenAccounts:[]}},orderFull:["external","output","cache","input","speed"],orderMini:["pet","quota5h","quotaWeek"],orderHidden:["header","duration","agents","usageChart"]};async function Ec(e){let t=!1,n,s=!1,a=document.hasFocus?.()!==!1,i=!1,l="",u=0,d=[],c=()=>t,p=h=>{h&&d.push(h)},m=(h,k,R)=>{h.addEventListener?.(k,R),p(()=>h.removeEventListener?.(k,R))};if(e.onDispose(()=>{if(!t){t=!0;for(let h of d.reverse())try{typeof h=="function"?h():h.dispose?.()}catch(k){e.log("warn",`面板释放失败：${k?.message||k}`)}}}),p(yo),Co(e),p(Ro),await ko(e,c),t)return{status:"disposed"};let g=document.createElement("style");g.dataset.ekdpMonitor="",g.textContent=`/* ===== 宿主页面微调 ===== */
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
  gap: 2px;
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
}`,document.head.append(g),p(()=>g.remove()),o.standaloneMode=!0,B.getItem("kimi-locale")&&Uo();let T=Pi(()=>e.log("warn","侧栏整理需要更新宿主后生效"));p(T);function S(){let h=document.hidden===!0,k=h||!a||!s;Rs(!h),Es(a),Ms(s),V(),Mi(k),fa(k),n?.setPaused(h)}let _=()=>{T.sync(o.widgetConfig.modules.pet?.sidebarTidy===!0),V();let h=o.widgetConfig.modules,k=o.els?.widget?.classList.contains("ksb-mini"),R=F=>!!(F&&F.show!=="hidden"&&(!k||F.show==="mini")),I=s&&(R(h.external)||R(h.header)&&h.header.stat==="balance"||R(h.pet)&&h.pet.stat==="balance");I!==i&&(i=I,I?n?.refreshBalance():n?.syncBalanceDemand())};ja({isDisposed:c,manualRefresh:()=>{n?.refresh()},refreshBalance:()=>{n?.refreshBalance()},cliLockAccumulate:!0,disableCacheHint:!0,enableSidebarTidyMenu:!0,onConfigChange:_,onModeChange:_,configRevision:()=>u,resolveConfig:h=>mo(h,gt),persistConfig:(h,k)=>go(h,k,gt)}),p(Za),Ca({isDisposed:c,getSessionId:Ti}),ia({isDisposed:c,petUpdateStatus:Cn,resolveAgentStatus:h=>ea(h,l),refreshBalance:()=>{n?.refreshBalance()},onQuotaReset:()=>{n?.refresh()}}),p(ma),Ai(),p(Ri),p(e.ui.mount("sidebar",h=>{if(t)return;let k=document.createElement("div");k.className="ekdp-monitor-host",h.append(k);let R=F=>{if(!F?.isTrusted||Va())return;let K=F.target?.closest?.(".ksb-external-row[data-url], .ksb-external-stat[data-url]");K&&(F.stopPropagation(),So(K.dataset.url))};k.addEventListener("click",R),_s(!0),Ya(k);let I;return typeof IntersectionObserver=="function"?(I=new IntersectionObserver(([F])=>{t||(s=F.isIntersecting,S(),_())}),I.observe(k)):(s=!0,S(),_()),Rs(document.hidden!==!0),Es(a),V(),()=>{I?.disconnect(),s=!1,_s(!1),Ms(!1),t||_(),k.removeEventListener("click",R),Ha(),k.remove()}})),m(globalThis,Gn,h=>{let{key:k,value:R}=h.detail||{};k!==X&&k!==on||(ve(k,R),k===X?(u+=1,Qt(R)):Ln())});try{let h=u,k=await e.storage.get(X);if(t)return{status:"disposed"};if(h===u)if(k!=null)ve(X,k);else if(e.storage.compareAndSet){let R=await e.storage.compareAndSet(X,k,gt);!t&&h===u&&ve(X,R.swapped?gt:R.current)}else await e.storage.set(X,gt),!t&&h===u&&ve(X,gt)}catch(h){e.log("warn",`面板布局读取失败：${h?.message||h}`)}return t?{status:"disposed"}:(await za(),t?{status:"disposed"}:(_(),Ci(),n=Ii(e,h=>{if(h.type==="status"||h.type==="account"){let k=h.type==="account"?"":h.status||"unknown";k!==l&&(l=k,Ze(),N(o.metrics.agentStatus))}Fn(h)},()=>e.activeSessionId?.()||"panel",()=>i),p(n),p(n.watchActivity()),m(globalThis,"ekd:active-session",h=>{n.syncSession(typeof h.detail=="string"?h.detail:void 0)}),m(globalThis,"ekd:account-switched",h=>{n.resetForAccountSwitch(h.detail?.accountId||h.detail?.account?.id||"")}),m(globalThis,"ekd:official-config-changed",()=>{n.refreshBalance({replace:!0})}),m(document,"visibilitychange",S),m(globalThis,"focus",()=>{a=!0,S()}),m(globalThis,"blur",()=>{a=!1,S()}),S(),!document.hidden&&a&&s&&io(),n.start(),{status:"active"}))}export{Ec as activate};
