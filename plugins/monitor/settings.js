/* KimiCode+ Monitor · 结构源自 bfjnbvf/kimi-code-monitor (MIT)，见同目录 LICENSE */

var p="kimi-statusbar.config",m="kimi-statusbar.mini",T="ekdp-monitor-storage-changed";function N(n,r){typeof CustomEvent=="function"&&globalThis.dispatchEvent?.(new CustomEvent(T,{detail:{key:n,value:r}}))}function A(n){return n!=null&&typeof n=="object"&&!Array.isArray(n)}function k(n){let r=A(n)?structuredClone(n):{},s=A(r.modules)?r.modules:{};return r.modules={...s,usageChart:{chartRange:"week",...s.usageChart},pet:{sidebarTidy:!1,...s.pet},speed:{durationFormat:"ttft",...s.speed},duration:{durationFormat:"ttft",...s.duration}},r}function x(n,r,s){if(JSON.stringify(r)===JSON.stringify(s))return n;if(!A(s))return s;let i=A(n)?{...n}:{};for(let[d,l]of Object.entries(s))JSON.stringify(r?.[d])!==JSON.stringify(l)&&(i[d]=x(i[d],r?.[d],l));return i}async function F(n,r,s,i){for(let d=0;d<5;d+=1){let l=await n.get(r),c=s(l);if(!n.compareAndSet)return await i(c),c;if((await n.compareAndSet(r,l,c)).swapped)return c}throw new Error("面板设置同时发生了变化，请重试")}var D={day:"24 小时",week:"7 天",month:"30 天"},J={ttft:"TTFT",total:"上轮总耗时"};function u(n,r,s){let i=document.createElement(n);return r&&(i.className=r),s!=null&&(i.textContent=s),i}function W(n,r){let s=document.createElement("style");s.textContent=`.ekdp-mon-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--ekds-text, var(--color-text, inherit));
  font: 13px/1.55 var(--font-ui, system-ui, sans-serif);
}
.ekdp-mon-intro {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--ekds-muted, var(--color-text-muted, var(--color-text-secondary, light-dark(#5c6370, #a3aab8))));
}
.ekdp-mon-group {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: var(--ekds-hairline, 1px solid var(--color-line, rgba(128, 128, 128, 0.22)));
  border-radius: var(--ekds-radius, 12px);
  background: var(--ekds-surface, var(--color-surface, light-dark(#f8f9fb, rgba(255, 255, 255, 0.04))));
}
.ekdp-mon-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 16px;
  border-top: var(--ekds-hairline, 1px solid var(--color-line, rgba(128, 128, 128, 0.2)));
}
.ekdp-mon-row:first-child { border-top: 0; }
.ekdp-mon-row-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ekdp-mon-row-text strong {
  font-size: 13px;
  font-weight: 500;
  color: var(--ekds-text, var(--color-text, inherit));
}
.ekdp-mon-seg {
  display: inline-flex;
  flex: none;
  gap: 2px;
  padding: 3px;
  border: var(--ekds-hairline, 1px solid var(--color-line, rgba(128, 128, 128, 0.22)));
  border-radius: 8px;
  background: var(--ekds-bg, var(--color-bg, light-dark(#eef0f4, rgba(0, 0, 0, 0.26))));
}
.ekdp-mon-seg button {
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--ekds-muted, var(--color-text-muted, var(--color-text-secondary, light-dark(#5c6370, #a3aab8))));
  font: 500 12px/1 var(--font-ui, system-ui, sans-serif);
  cursor: pointer;
  white-space: nowrap;
  transition: background 120ms ease, color 120ms ease;
}
.ekdp-mon-seg button:hover {
  color: var(--ekds-text, var(--color-text, inherit));
}
.ekdp-mon-seg button[aria-pressed="true"] {
  background: var(--ekds-surface, var(--color-surface-raised, light-dark(#ffffff, rgba(255, 255, 255, 0.14))));
  color: var(--ekds-text, var(--color-text, inherit));
  box-shadow: 0 1px 2px light-dark(rgba(15, 23, 42, 0.08), rgba(0, 0, 0, 0.35));
}
.ekdp-mon-switch {
  flex: none;
  width: 36px;
  height: 20px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--ekds-line, rgba(128, 128, 128, 0.3)) 85%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--ekds-muted, #888) 26%, transparent);
  cursor: pointer;
  position: relative;
  transition: background 140ms ease, border-color 140ms ease;
}
.ekdp-mon-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transition: transform 140ms ease;
}
.ekdp-mon-switch[aria-pressed="true"] {
  border-color: transparent;
  background: var(--ekds-accent, var(--color-accent, #2563eb));
}
.ekdp-mon-switch[aria-pressed="true"]::after {
  transform: translateX(16px);
}
.ekdp-mon-switch:focus-visible,
.ekdp-mon-seg button:focus-visible {
  outline: none;
  box-shadow: var(--ekds-ring, 0 0 0 2px var(--color-accent, #2563eb));
}
.ekdp-mon-note {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ekds-muted, var(--color-text-muted, var(--color-text-secondary, light-dark(#5c6370, #a3aab8))));
}
.ekdp-mon-ok {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--success, #27865a);
}
.ekdp-mon-error {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--color-danger, var(--danger, #c64b52));
}

.ekdp-mon-group[hidden] { display: none; }
@media (max-width: 480px) {
  .ekdp-mon-row { flex-wrap: wrap; gap: 8px 16px; }
}
`,r.append(s);let i=u("div","ekdp-mon-settings"),d=u("p","ekdp-mon-note","正在读取已保存的设置…");d.setAttribute("role","status");let l=u("div","ekdp-mon-group");l.hidden=!0,i.append(u("p","ekdp-mon-intro","在聊天旁查看本会话用量、额度与重置时间。数据来自本机缓存指标与核心余额读取。"),l,d),r.append(i);let c,g="0",f=!1,M=Promise.resolve(),w=new Set,_=new Map,I=new Map;function b(o,t){f||(d.className=t==="error"?"ekdp-mon-error":t==="ok"?"ekdp-mon-ok":"ekdp-mon-note",d.textContent=o)}function C(o){M=M.then(()=>{if(!f)return o()})}async function O(o){try{let t=await F(n.storage,p,a=>{let h=k(a),G=structuredClone(h);return o(G),x(a??{},h,G)},async a=>{await n.storage.set(p,a)}),e=k(t);f||(c=e,S()),N(p,t),b("已保存","ok")}catch(t){b(`保存失败，仍在使用上次保存的设置：${t?.message||t}`,"error")}}function y(o,t,e){let a=u("div","ekdp-mon-row"),h=u("div","ekdp-mon-row-text");return h.append(u("strong","",o),u("span","ekdp-mon-note",t)),a.append(h,e),a}function L(o,t){let e=u("button","ekdp-mon-switch");return e.type="button",e.setAttribute("role","switch"),e.setAttribute("aria-label",o),e.addEventListener("click",()=>C(t)),e}let v=u("div","ekdp-mon-seg");v.setAttribute("role","group"),v.setAttribute("aria-label","消耗图默认窗口");for(let[o,t]of Object.entries(D)){let e=u("button","",t);e.type="button",e.addEventListener("click",()=>C(()=>O(a=>{a.modules.usageChart.chartRange=o}))),_.set(o,e),v.append(e)}let j=L("侧栏整理",()=>O(o=>{o.modules.pet.sidebarTidy=!o.modules.pet.sidebarTidy})),R=L("迷你模式",async()=>{try{let o=await F(n.storage,m,t=>t==="1"?"0":"1",t=>n.storage.set(m,t));f||(g=o,S()),N(m,o),b("已保存","ok")}catch(o){b(`保存失败，仍在使用上次保存的设置：${o?.message||o}`,"error")}}),E=u("div","ekdp-mon-seg");E.setAttribute("role","group"),E.setAttribute("aria-label","耗时口径");for(let[o,t]of Object.entries(J)){let e=u("button","",t);e.type="button",e.addEventListener("click",()=>C(()=>O(a=>{a.modules.speed.durationFormat=o,a.modules.duration.durationFormat=o}))),I.set(o,e),E.append(e)}l.append(y("消耗图默认窗口","打开面板时图表显示的区间。",v),y("迷你模式","保留宠物与额度条，点击面板可展开完整区。",R),y("侧栏整理","隐藏官方侧栏顶部的品牌标志，对齐新建对话行与折叠按钮。",j),y("耗时口径","速度右上角与耗时模块默认显示首 Token 延迟（TTFT）或上轮总耗时。",E));function S(){for(let[t,e]of _)e.setAttribute("aria-pressed",String(c?.modules.usageChart.chartRange===t));let o=c?.modules.speed?.durationFormat==="total"?"total":"ttft";for(let[t,e]of I)e.setAttribute("aria-pressed",String(o===t));for(let[t,e]of[[R,g==="1"],[j,c?.modules.pet.sidebarTidy===!0]])t.setAttribute("aria-pressed",String(e)),t.setAttribute("aria-checked",String(e))}let q=o=>{let{key:t,value:e}=o.detail||{};t!==p&&t!==m||(w.add(t),t===p?c=k(e):g=e==="1"?"1":"0",S())};return globalThis.addEventListener?.(T,q),Promise.allSettled([n.storage.get(p),n.storage.get(m)]).then(([o,t])=>{if(f)return;w.has(p)||(c=k(o.value)),w.has(m)||(g=t.value==="1"?"1":"0"),S(),l.hidden=!1;let e=[o,t].find(a=>a.status==="rejected");b(e?`读取设置失败，可在保存时重试：${e.reason?.message||e.reason}`:"",e?"error":"")}),()=>{f=!0,globalThis.removeEventListener?.(T,q),s.remove(),i.remove()}}export{W as renderSettings};
