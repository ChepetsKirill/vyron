const $ = (id) => document.getElementById(id);
let statusData = {};

function tokenFor(id) { return $(id).value.trim(); }
function headers(token) { return { "Content-Type": "application/json", "Authorization": `Bearer ${token}` }; }
function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2800);
}
function showNotice(id, message, isError=false) {
  const el = $(id);
  el.textContent = message;
  el.classList.remove("hidden");
  el.style.background = isError ? "#3a202c" : "#172b3b";
  el.style.color = isError ? "#ffc2ce" : "#b9e8d9";
}
async function loadStatus() {
  try {
    const res = await fetch("/api/status");
    statusData = await res.json();
    $("ai-status").textContent = statusData.aiConfigured ? "Configured" : "Not configured";
    $("discord-status").textContent = statusData.discordReady ? "Connected" : "Not connected";
    $("chat-pill").textContent = statusData.aiConfigured ? "AI ready" : "AI not configured";
    $("discord-pill").textContent = statusData.discordReady ? "Bot connected" : "Bot offline";
    loadLinksCount();
  } catch { $("ai-status").textContent = "Unavailable"; $("discord-status").textContent = "Unavailable"; }
}
async function loadLinksCount() {
  const token = tokenFor("links-token");
  if (!token) return;
  try {
    const res = await fetch("/api/links", { headers: headers(token) });
    if (res.ok) $("link-count").textContent = (await res.json()).length;
  } catch {}
}
document.querySelectorAll(".nav").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll(".nav").forEach(b => b.classList.remove("active"));
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active-view"));
  button.classList.add("active");
  $(button.dataset.view).classList.add("active-view");
  $("page-title").textContent = button.querySelector("span").textContent;
}));

$("chat-form").addEventListener("submit", async e => {
  e.preventDefault();
  const message = $("chat-message").value.trim();
  const token = tokenFor("chat-token");
  if (!message || !token) return toast("Enter your admin token and a message.");
  const log = $("chat-log");
  const user = document.createElement("div");
  user.className = "bubble user"; user.textContent = message; log.appendChild(user);
  $("chat-message").value = "";
  const waiting = document.createElement("div");
  waiting.className = "bubble assistant"; waiting.textContent = "Thinking…"; log.appendChild(waiting);
  try {
    const res = await fetch("/api/chat", { method:"POST", headers:headers(token), body:JSON.stringify({message}) });
    const data = await res.json();
    waiting.textContent = data.reply || data.error || "Something went wrong.";
  } catch { waiting.textContent = "Could not reach the VYRON server."; }
  log.scrollTop = log.scrollHeight;
});

async function refreshLinks() {
  const token = tokenFor("links-token");
  if (!token) return;
  const body = $("link-list");
  try {
    const res = await fetch("/api/links", { headers:headers(token) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    $("link-count").textContent = data.length;
    body.replaceChildren();
    if (!data.length) {
      const row = body.insertRow(); const cell = row.insertCell(); cell.colSpan=3; cell.className="muted"; cell.textContent="No links yet."; return;
    }
    data.forEach(item => {
      const row = body.insertRow();
      const short = `${location.origin}/${item.code}`;
      const c1=row.insertCell(), c2=row.insertCell(), c3=row.insertCell();
      const a=document.createElement("a"); a.href=short; a.target="_blank"; a.rel="noopener"; a.textContent=short; c1.appendChild(a);
      c2.textContent=item.url; c3.textContent=item.clicks;
    });
  } catch (err) { body.replaceChildren(); const row=body.insertRow(); const cell=row.insertCell(); cell.colSpan=3; cell.textContent=err.message; }
}
$("links-token").addEventListener("change", refreshLinks);
$("link-form").addEventListener("submit", async e => {
  e.preventDefault();
  const token=tokenFor("links-token");
  if (!token) return toast("Enter your admin token first.");
  try {
    const res=await fetch("/api/links",{method:"POST",headers:headers(token),body:JSON.stringify({url:$("link-url").value,alias:$("link-alias").value})});
    const data=await res.json();
    if(!res.ok) throw new Error(data.error);
    showNotice("link-result",`Created: ${data.shortUrl}`);
    $("link-url").value=""; $("link-alias").value="";
    refreshLinks();
  } catch(err) { showNotice("link-result",err.message,true); }
});
$("discord-form").addEventListener("submit", async e => {
  e.preventDefault();
  const token=tokenFor("discord-token");
  if(!token) return toast("Enter your admin token first.");
  try {
    const res=await fetch("/api/discord/send",{method:"POST",headers:headers(token),body:JSON.stringify({channelId:$("channel-id").value,message:$("discord-message").value})});
    const data=await res.json();
    if(!res.ok) throw new Error(data.error);
    showNotice("discord-result","Message sent successfully.");
    $("discord-message").value="";
  } catch(err) { showNotice("discord-result",err.message,true); }
});
loadStatus();
setInterval(loadStatus, 15000);
