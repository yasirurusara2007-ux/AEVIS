/* AEVIS Security Gateway — Updates 08–12 (local prototype only) */
(() => {
  "use strict";
  const KEY = "aevis_security_advanced_v1";
  const $ = (selector) => document.querySelector(selector);
  const defaults = {
    identity:{lockOpen:true,lockIdle:true,sensitive:true,method:"fingerprint",devices:[]},
    protection:{memories:true,files:true,credentials:true},
    retention:{memories:"90",logs:"30",files:"365",temporary:"7"},
    recovery:[],
    backup:{schedule:"weekly",history:[]},
    testing:{schedule:"weekly",lastRun:null,results:[]}
  };
  let data;
  try { data = Object.assign({}, defaults, JSON.parse(localStorage.getItem(KEY) || "{}")); }
  catch (_) { data = {...defaults}; }
  data.identity = {...defaults.identity,...(data.identity||{})};
  data.protection = {...defaults.protection,...(data.protection||{})};
  data.retention = {...defaults.retention,...(data.retention||{})};
  data.backup = {...defaults.backup,...(data.backup||{})};
  data.testing = {...defaults.testing,...(data.testing||{})};
  data.recovery = Array.isArray(data.recovery)?data.recovery:[];
  data.identity.devices = Array.isArray(data.identity.devices)?data.identity.devices:[];
  data.backup.history = Array.isArray(data.backup.history)?data.backup.history:[];
  data.testing.results = Array.isArray(data.testing.results)?data.testing.results:[];
  const save = () => {
    try { localStorage.setItem(KEY,JSON.stringify(data)); }
    catch (_) { toast("Could not save these local preferences."); }
  };
  const toast = (message) => {
    const node=$("#toast");
    if(node){node.textContent=message;node.classList.add("show");setTimeout(()=>node.classList.remove("show"),2300);}
  };
  const node = (tag, cls, text) => {
    const el=document.createElement(tag);
    if(cls) el.className=cls;
    if(text!==undefined) el.textContent=text;
    return el;
  };
  const button = (label, cls, handler) => {
    const el=node("button",cls,label);el.type="button";el.addEventListener("click",handler);return el;
  };
  const fieldValue = (id) => {const el=$("#"+id);return el?el.value:"";};
  const setChecked = (id,value) => {const el=$("#"+id);if(el)el.checked=!!value;};
  const setValue = (id,value) => {const el=$("#"+id);if(el)el.value=value;};
  function renderDevices(){
    const host=$("#trustedDeviceList"),count=$("#trustedDeviceCount");if(!host||!count)return;
    host.replaceChildren();count.textContent=data.identity.devices.length+" registered";
    if(!data.identity.devices.length){host.append(node("p","advanced-empty","No trusted devices registered."));return;}
    data.identity.devices.forEach(device=>{
      const row=node("div","advanced-list-row");
      const info=node("div","advanced-list-copy");
      info.append(node("b","",device.name),node("small","",device.addedAt+" · local record"));
      row.append(info,button("Remove","advanced-remove",()=>{
        data.identity.devices=data.identity.devices.filter(item=>item.id!==device.id);save();renderDevices();toast("Device removed from this local list.");
      }));
      host.append(row);
    });
  }
  function renderRecovery(){
    const host=$("#recoveryAreaList"),count=$("#recoveryItemCount");if(!host||!count)return;
    host.replaceChildren();count.textContent=data.recovery.length+" ITEMS";
    if(!data.recovery.length){host.append(node("p","advanced-empty","Recovery area is empty."));return;}
    data.recovery.forEach(item=>{
      const row=node("div","advanced-list-row");const info=node("div","advanced-list-copy");
      info.append(node("b","",item.label),node("small","",item.time+" · demo placeholder"));
      row.append(info,button("Remove","advanced-remove",()=>{data.recovery=data.recovery.filter(x=>x.id!==item.id);save();renderRecovery();toast("Demo item removed.");}));
      host.append(row);
    });
  }
  function renderBackups(){
    const host=$("#backupHistory"),stats=$("#backupStats");if(!host||!stats)return;
    stats.replaceChildren();
    [[data.backup.history.length,"Plan snapshots"],[data.backup.schedule==="manual"?"Manual":data.backup.schedule,"Preferred schedule"]].forEach(([value,label])=>{
      const card=node("div","backup-stat");card.append(node("b","",String(value)),node("small","",label));stats.append(card);
    });
    host.replaceChildren();
    if(!data.backup.history.length){host.append(node("p","advanced-empty","No local plan snapshots created."));return;}
    data.backup.history.slice().reverse().forEach(item=>{
      const row=node("div","advanced-list-row");const info=node("div","advanced-list-copy");
      info.append(node("b","","Plan snapshot"),node("small","",item.time+" · "+item.schedule+" · preferences only"));
      row.append(info,node("span","advanced-status","LOCAL"));host.append(row);
    });
  }
  function renderTests(){
    const host=$("#securityTestResults"),overview=$("#securityHealthOverview");if(!host||!overview)return;
    host.replaceChildren();
    if(!data.testing.lastRun){overview.replaceChildren(node("b","","Awaiting first check"),node("small","","Run a manual check to inspect this prototype's local configuration."));return;}
    const failed=data.testing.results.filter(x=>x.status!=="PASS").length;
    overview.replaceChildren(node("b","",failed?"Review recommended":"Prototype checks passed"),node("small","",data.testing.lastRun+" · "+failed+" item(s) need attention"));
    data.testing.results.forEach(result=>{
      const row=node("div","advanced-list-row");
      const info=node("div","advanced-list-copy");info.append(node("b","",result.name),node("small","",result.detail));
      row.append(info,node("span","test-status "+result.status.toLowerCase(),result.status));host.append(row);
    });
  }
  function render(){
    setChecked("idLockOpen",data.identity.lockOpen);setChecked("idLockIdle",data.identity.lockIdle);setChecked("idSensitive",data.identity.sensitive);
    setValue("identityMethod",data.identity.method);
    setChecked("protectMemories",data.protection.memories);setChecked("protectFiles",data.protection.files);setChecked("protectCredentials",data.protection.credentials);
    Object.entries(data.retention).forEach(([key,value])=>{const el=document.querySelector('[data-retention="'+key+'"]');if(el)el.value=value;});
    setValue("backupSchedule",data.backup.schedule);setValue("securityTestSchedule",data.testing.schedule);
    renderDevices();renderRecovery();renderBackups();renderTests();
  }
  ["idLockOpen","idLockIdle","idSensitive"].forEach(id=>{
    $("#"+id)?.addEventListener("change",event=>{const key={idLockOpen:"lockOpen",idLockIdle:"lockIdle",idSensitive:"sensitive"}[id];data.identity[key]=event.target.checked;save();toast("Identity preference saved locally.");});
  });
  $("#identityMethod")?.addEventListener("change",event=>{data.identity.method=event.target.value;save();toast("Verification preference saved.");});
  $("#trustThisDevice")?.addEventListener("click",()=>{
    const device={id:"device-"+Date.now(),name:"This browser / device",addedAt:new Date().toLocaleString()};
    if(data.identity.devices.some(x=>x.name===device.name))return toast("This device is already in the local list.");
    data.identity.devices.push(device);save();renderDevices();toast("Device added to the local trust list.");
  });
  ["protectMemories","protectFiles","protectCredentials"].forEach(id=>{
    $("#"+id)?.addEventListener("change",event=>{const key={protectMemories:"memories",protectFiles:"files",protectCredentials:"credentials"}[id];data.protection[key]=event.target.checked;save();toast("Data protection preference saved.");});
  });
  document.querySelectorAll("[data-retention]").forEach(el=>el.addEventListener("change",()=>{
    data.retention[el.dataset.retention]=el.value;save();toast("Retention preference saved locally.");
  }));
  $("#stageSampleRecovery")?.addEventListener("click",()=>{
    data.recovery.unshift({id:"demo-"+Date.now(),label:"Demo item awaiting review",time:new Date().toLocaleString()});
    data.recovery=data.recovery.slice(0,20);save();renderRecovery();toast("Demo recovery item added.");
  });
  $("#clearRecovery")?.addEventListener("click",()=>{
    if(!data.recovery.length)return toast("Recovery area is already empty.");
    if(!window.confirm("Clear the local demo recovery area?"))return;
    data.recovery=[];save();renderRecovery();toast("Recovery area cleared.");
  });
  $("#backupSchedule")?.addEventListener("change",event=>{data.backup.schedule=event.target.value;save();renderBackups();toast("Backup schedule preference saved.");});
  $("#createRecoveryPoint")?.addEventListener("click",()=>{
    data.backup.history.push({id:"snapshot-"+Date.now(),time:new Date().toLocaleString(),schedule:data.backup.schedule});
    data.backup.history=data.backup.history.slice(-30);save();renderBackups();toast("Local plan snapshot created; no private data was backed up.");
  });
  $("#exportBackupHistory")?.addEventListener("click",()=>{
    const payload={format:"AEVIS local backup-plan history",createdAt:new Date().toISOString(),notice:"This file contains preference metadata only. It is not an encrypted backup and contains no memories, files or credentials.",backup:data.backup};
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="aevis-backup-plan-history.json";document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);
    toast("Backup plan history exported.");
  });
  $("#securityTestSchedule")?.addEventListener("change",event=>{data.testing.schedule=event.target.value;save();toast("Future test schedule preference saved.");});
  $("#runSecurityTests")?.addEventListener("click",()=>{
    const results=[];
    const checks=[
      ["Security dashboard sections",!!$("#identityTrustPanel")&&!!$("#dataProtectionPanel")&&!!$("#privacyLifecyclePanel")&&!!$("#backupRecoveryPanel")&&!!$("#securityHealthPanel"),"Checks that all five management panels are present."],
      ["Local preference storage",(()=>{try{localStorage.setItem(KEY,JSON.stringify(data));return JSON.parse(localStorage.getItem(KEY)||"null")!==null;}catch(_){return false;}})(),"Checks whether this browser can save and read the prototype preferences."],
      ["Activity integration bridge",!!(window.AEVISActivity&&typeof window.AEVISActivity.record==="function"),"Checks whether the existing local activity bridge is available."],
      ["Security profile control",!!$("#securityProfile"),"Checks whether the local security profile selector is present."],
      ["Real encryption / authentication",false,"Not implemented in this web prototype; requires native Android and backend security."],
      ["Background scheduled testing",false,"No background scheduler is connected; the selected schedule is only a preference."]
    ];
    results.forEach(([name,pass,detail])=>results.push); // no-op to keep result mapping explicit
    data.testing.results=checks.map(([name,pass,detail])=>({name,status:pass?"PASS":"NOT IMPLEMENTED",detail}));
    data.testing.lastRun=new Date().toLocaleString();save();renderTests();
    const issues=data.testing.results.filter(x=>x.status!=="PASS").length;
    toast("Prototype check complete: "+issues+" item(s) need real implementation.");
    if(window.AEVISActivity&&typeof window.AEVISActivity.record==="function"){
      window.AEVISActivity.record({title:"Security health check completed",detail:"Local prototype self-check completed; "+issues+" item(s) are not implemented.",category:"Security",status:"Review required",source:"Security Testing & Health Center 1.0",severity:"warning",result:"Limited local self-check only; not a security certification."});
    }
  });
  render();
})();