/* KimiCode+ Monitor · 结构源自 bfjnbvf/kimi-code-monitor (MIT)，见同目录 LICENSE */

var l="kimi-statusbar.config",f="kimi-statusbar.mini",v="ekdp-monitor-storage-changed";function A(n,r){typeof CustomEvent=="function"&&globalThis.dispatchEvent?.(new CustomEvent(v,{detail:{key:n,value:r}}))}function S(n){return n!=null&&typeof n=="object"&&!Array.isArray(n)}function y(n){let r=S(n)?structuredClone(n):{},s=S(r.modules)?r.modules:{};return r.modules={...s,usageChart:{chartRange:"week",...s.usageChart},pet:{sidebarTidy:!1,...s.pet}},r}function O(n,r,s){if(JSON.stringify(r)===JSON.stringify(s))return n;if(!S(s))return s;let i=S(n)?{...n}:{};for(let[a,d]of Object.entries(s))JSON.stringify(r?.[a])!==JSON.stringify(d)&&(i[a]=O(i[a],r?.[a],d));return i}async function N(n,r,s,i){for(let a=0;a<5;a+=1){let d=await n.get(r),p=s(d);if(!n.compareAndSet)return await i(p),p;if((await n.compareAndSet(r,d,p)).swapped)return p}throw new Error("面板设置同时发生了变化，请重试")}var M={day:"24 小时",week:"7 天",month:"30 天"};function c(n,r,s){let i=document.createElement(n);return r&&(i.className=r),s!=null&&(i.textContent=s),i}function F(n,r){let s=document.createElement("style");s.textContent=`.ekdp-mon-settings {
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
`,r.append(s);let i=c("div","ekdp-mon-settings"),a=c("p","ekdp-mon-note","正在读取已保存的设置…");a.setAttribute("role","status");let d=c("div","ekdp-mon-group");d.hidden=!0,i.append(c("p","ekdp-mon-intro","在聊天旁查看本会话用量、额度与重置时间。数据来自本机缓存指标与核心余额读取。"),d,a),r.append(i);let p,m="0",g=!1,T=Promise.resolve(),w=new Set,x=new Map;function b(t,e){g||(a.className=e==="error"?"ekdp-mon-error":e==="ok"?"ekdp-mon-ok":"ekdp-mon-note",a.textContent=t)}function _(t){T=T.then(()=>{if(!g)return t()})}async function I(t){try{let e=await N(n.storage,l,u=>{let h=y(u),J=structuredClone(h);return t(J),O(u??{},h,J)},async u=>{await n.storage.set(l,u)}),o=y(e);g||(p=o,E()),A(l,e),b("已保存","ok")}catch(e){b(`保存失败，仍在使用上次保存的设置：${e?.message||e}`,"error")}}function C(t,e,o){let u=c("div","ekdp-mon-row"),h=c("div","ekdp-mon-row-text");return h.append(c("strong","",t),c("span","ekdp-mon-note",e)),u.append(h,o),u}function j(t,e){let o=c("button","ekdp-mon-switch");return o.type="button",o.setAttribute("role","switch"),o.setAttribute("aria-label",t),o.addEventListener("click",()=>_(e)),o}let k=c("div","ekdp-mon-seg");k.setAttribute("role","group"),k.setAttribute("aria-label","消耗图默认窗口");for(let[t,e]of Object.entries(M)){let o=c("button","",e);o.type="button",o.addEventListener("click",()=>_(()=>I(u=>{u.modules.usageChart.chartRange=t}))),x.set(t,o),k.append(o)}let R=j("侧栏整理",()=>I(t=>{t.modules.pet.sidebarTidy=!t.modules.pet.sidebarTidy})),G=j("迷你模式",async()=>{try{let t=await N(n.storage,f,e=>e==="1"?"0":"1",e=>n.storage.set(f,e));g||(m=t,E()),A(f,t),b("已保存","ok")}catch(t){b(`保存失败，仍在使用上次保存的设置：${t?.message||t}`,"error")}});d.append(C("消耗图默认窗口","打开面板时图表显示的区间。",k),C("迷你模式","保留宠物与额度条，点击面板可展开完整区。",G),C("侧栏整理","隐藏官方侧栏顶部的品牌标志，对齐新建对话行与折叠按钮。",R));function E(){for(let[t,e]of x)e.setAttribute("aria-pressed",String(p?.modules.usageChart.chartRange===t));for(let[t,e]of[[G,m==="1"],[R,p?.modules.pet.sidebarTidy===!0]])t.setAttribute("aria-pressed",String(e)),t.setAttribute("aria-checked",String(e))}let L=t=>{let{key:e,value:o}=t.detail||{};e!==l&&e!==f||(w.add(e),e===l?p=y(o):m=o==="1"?"1":"0",E())};return globalThis.addEventListener?.(v,L),Promise.allSettled([n.storage.get(l),n.storage.get(f)]).then(([t,e])=>{if(g)return;w.has(l)||(p=y(t.value)),w.has(f)||(m=e.value==="1"?"1":"0"),E(),d.hidden=!1;let o=[t,e].find(u=>u.status==="rejected");b(o?`读取设置失败，可在保存时重试：${o.reason?.message||o.reason}`:"",o?"error":"")}),()=>{g=!0,globalThis.removeEventListener?.(v,L),s.remove(),i.remove()}}export{F as renderSettings};
