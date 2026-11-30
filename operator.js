const API_BASE = (location.port === "5500" || location.port === "5501") ? "http://localhost:3000" : "";
let devices = [];
let selectedDevice = "";

async function api(url, opts = {}) {
  const res = await fetch(API_BASE + url, { credentials: "include", ...opts });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { location.href = "loginpage.html"; throw new Error("Session habis."); }
  if (!res.ok) throw new Error(data.error || "Request gagal");
  return data;
}
function esc(v){return String(v ?? "--").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));}
function dateFmt(v){return v ? new Date(v).toLocaleString("id-ID",{dateStyle:"short",timeStyle:"short"}) : "Belum ada data";}
function online(d){const t=d.lastSeen?new Date(d.lastSeen).getTime():NaN;return Boolean(d.enabled && Number.isFinite(t) && Date.now()-t<15*60*1000);}
async function locateKecamatan(kecamatan){
  const q = /indonesia/i.test(kecamatan) ? kecamatan : `${kecamatan}, Jawa Timur, Indonesia`;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, {headers:{"Accept":"application/json"}});
  if(!res.ok) throw new Error("Layanan pencarian lokasi tidak tersedia. Coba lagi.");
  const results = await res.json();
  if(!results.length) throw new Error("Kecamatan tidak ditemukan. Tulis nama kecamatan dan kabupatennya, misalnya Buduran, Sidoarjo.");
  return {lat:Number(results[0].lat),lng:Number(results[0].lon)};
}

function showPage(id, hash=true){
  const page=document.getElementById(id); if(!page)return;
  document.querySelectorAll(".page").forEach(x=>x.classList.remove("active")); page.classList.add("active");
  document.querySelectorAll("nav a").forEach(x=>x.classList.toggle("active",x.dataset.page===id));
  const link=document.querySelector(`nav a[data-page="${id}"]`);
  document.getElementById("pageTitle").textContent=link?.innerText.trim() || "Overview";
  document.getElementById("pageSubtitle").textContent={overview:"Kontrol teknis Automatic Weather Station.",devices:"Manajemen perangkat dan konfigurasi MQTT.",telemetry:"Data sensor terakhir dari perangkat AWS.",backup:"Cadangan konfigurasi dan histori server."}[id];
  document.getElementById("sidebar")?.classList.remove("open");
  if(hash) history.replaceState(null,"",`#${id}`);
  if(id==="devices") renderDevices();
  if(id==="telemetry") renderTelemetry();
}
function setupNav(){
  document.querySelectorAll("nav a").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();showPage(a.dataset.page);}));
  window.addEventListener("hashchange",()=>showPage(location.hash.slice(1)||"overview",false));
  document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>showPage(b.dataset.go));
  document.getElementById("menuBtn")?.addEventListener("click",()=>document.getElementById("sidebar").classList.toggle("open"));
  showPage(location.hash.slice(1)||"overview",false);
}

async function loadDevices(){
  devices=await api("/api/operator/devices");
  if(!selectedDevice || !devices.some(d=>d.id===selectedDevice)) selectedDevice=devices[0]?.id||"";
  const sel=document.getElementById("telemetryDevice");
  sel.innerHTML=devices.length?devices.map(d=>`<option value="${esc(d.id)}">${esc(d.name)} — ${esc(d.id)}</option>`).join(""):"<option>Tidak ada AWS</option>";
  sel.value=selectedDevice;
  renderOverview(); renderDevices(); renderTelemetry();
}
async function renderOverview(){
  document.getElementById("totalDevices").textContent=devices.length;
  document.getElementById("enabledDevices").textContent=`${devices.filter(d=>d.enabled).length} aktif`;
  document.getElementById("onlineDevices").textContent=devices.filter(online).length;
  const all=await api("/api/operator/backup");
  document.getElementById("historyCount").textContent=all.history.length;
  document.getElementById("backupSize").textContent=`${all.history.length} record`;
  const status=await api("/api/status");
  document.getElementById("mqttStatus").textContent=status.mqttConnected?"Terhubung":"Terputus";
  document.getElementById("overviewDevices").innerHTML=devices.length?devices.map(d=>`<div class="device-mini"><span class="status-dot ${online(d)?"online":"offline"}"></span><div><b>${esc(d.name)}</b><small>${esc(d.id)} · ${dateFmt(d.lastSeen)}</small></div><strong class="${online(d)?"green-text":"muted-text"}">${online(d)?"ONLINE":"OFFLINE"}</strong></div>`).join(""):emptyState("Belum ada AWS.");
  const recent=all.history.slice().sort((a,b)=>new Date(b.timestamp)-new Date(a.timestamp)).slice(0,6);
  document.getElementById("recentTelemetry").innerHTML=recent.length?recent.map(x=>`<div class="telemetry-row"><div><b>${esc(x.deviceId)}</b><small>${dateFmt(x.timestamp)}</small></div><strong>${x.temperature==null?"--":Number(x.temperature).toFixed(1)+" °C"}</strong></div>`).join(""):emptyState("Belum ada telemetry.");
}
function emptyState(t){return `<div class="empty">${esc(t)}</div>`;}
function renderDevices(){
  const body=document.getElementById("deviceTable");
  body.innerHTML=devices.length?devices.map(d=>`<tr><td><div class="device-name"><span class="status-dot ${online(d)?"online":"offline"}"></span><div><b>${esc(d.name)}</b><small>${esc(d.id)}</small></div></div></td><td>${esc(d.location)}</td><td><code>${esc(d.topic)}</code></td><td><span class="badge ${d.enabled?"enabled":"disabled"}">${d.enabled?"AKTIF":"NONAKTIF"}</span></td><td><div class="actions"><button class="small-btn" onclick="toggleDevice('${encodeURIComponent(d.id)}',${!d.enabled})">${d.enabled?"Nonaktifkan":"Aktifkan"}</button><button class="small-btn danger" onclick="deleteDevice('${encodeURIComponent(d.id)}')">Hapus</button></div></td></tr>`).join(""): `<tr><td colspan="5">${emptyState("Belum ada device.")}</td></tr>`;
}
async function renderTelemetry(){
  if(!selectedDevice)return;
  const d=await api(`/api/latest?device=${encodeURIComponent(selectedDevice)}`);
  const items=[['Suhu',d.temperature,'°C','thermometer'],['Kelembapan Udara',d.humidity,'%','droplets'],['Kelembapan Tanah',d.soil,'%','sprout'],['Level Air',d.water,'cm','waves'],['Hujan',d.rain,'mm','cloud-rain'],['Angin',d.wind,'km/h','wind'],['Getaran',d.vibration?'Terdeteksi':'Normal','','activity'],['Kemiringan',d.tilt,'°','move-diagonal']];
  document.getElementById("telemetryCards").innerHTML=items.map(x=>`<article class="telemetry-card"><div class="telemetry-icon"><i data-lucide="${x[3]}"></i></div><small>${x[0]}</small><strong>${x[1]===null||x[1]===undefined||x[1]===""?"--":typeof x[1]==="number"?Number(x[1]).toFixed(1)+x[2]:x[1]}</strong><span>${selectedDevice}</span></article>`).join(""); lucide.createIcons();
}
async function toggleDevice(id,enabled){await api(`/api/operator/devices/${id}`,{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled})});await loadDevices();}
async function deleteDevice(id){const d=devices.find(x=>encodeURIComponent(x.id)===id);if(!d||!(await appConfirm(`Hapus ${d.name}? Perangkat akan dihapus dari daftar AWS.`,{title:"Hapus perangkat?",okText:"Hapus perangkat",danger:true})))return;await api(`/api/operator/devices/${id}`,{method:"DELETE"});await loadDevices();}
window.toggleDevice=toggleDevice;window.deleteDevice=deleteDevice;

document.getElementById("telemetryDevice").onchange=e=>{selectedDevice=e.target.value;renderTelemetry();};
document.getElementById("refreshBtn").onclick=loadDevices;
document.getElementById("logoutBtn").onclick=async()=>{await api("/api/logout",{method:"POST"});location.href="index.html#dashboard";};
document.getElementById("addDeviceBtn").onclick=()=>document.getElementById("modal").classList.add("show");
document.getElementById("closeModal").onclick=()=>document.getElementById("modal").classList.remove("show");
document.getElementById("deviceForm").onsubmit=async e=>{e.preventDefault();const submit=e.target.querySelector('button[type="submit"],button.primary');if(submit){submit.disabled=true;submit.textContent="Mencari lokasi...";}try{const locationName=document.getElementById("fLocation").value.trim();const coords=await locateKecamatan(locationName);await api("/api/operator/devices",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:document.getElementById("fId").value.trim(),name:document.getElementById("fName").value.trim(),location:locationName,lat:coords.lat,lng:coords.lng,topic:document.getElementById("fTopic").value.trim()})});e.target.reset();document.getElementById("modal").classList.remove("show");await loadDevices();showPage("devices");}catch(err){alert(err.message);}finally{if(submit){submit.disabled=false;submit.textContent="Simpan Device";}}};
document.getElementById("downloadBackup").onclick=async()=>{const d=await api("/api/operator/backup");const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,2)],{type:"application/json"}));a.download="aws-backup-7-hari.json";a.click();};
(async()=>{try{lucide.createIcons();setupNav();const me=await api("/api/me");if(!me.loggedIn){location.href="loginpage.html";return}document.getElementById("userEmail").textContent=me.user?.email||"Operator";await loadDevices();setInterval(loadDevices,30000);}catch(e){console.error(e);}})();
