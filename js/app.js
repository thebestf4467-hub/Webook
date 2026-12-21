const modeButtons=[...document.querySelectorAll(".mode-option")];
const ageDialog=document.getElementById("ageDialog"),loginDialog=document.getElementById("loginDialog"),toast=document.getElementById("toast");
let selectedMode="text",toastTimer;
function notify(message){toast.textContent=message;toast.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),3600)}
modeButtons.forEach(button=>button.addEventListener("click",()=>{selectedMode=button.dataset.mode;modeButtons.forEach(item=>{const active=item===button;item.classList.toggle("active",active);item.setAttribute("aria-pressed",String(active))})}));
document.getElementById("startButton").addEventListener("click",()=>ageDialog.showModal());
document.getElementById("confirmAge").addEventListener("click",()=>{ageDialog.close();notify(selectedMode==="text"?"تم اختيار المحادثة النصية. ربط الحسابات والمطابقة قيد التنفيذ.":"تم اختيار محادثة الفيديو. ربط الحسابات والاتصال قيد التنفيذ.")});
document.getElementById("cancelAge").addEventListener("click",()=>ageDialog.close());
document.getElementById("loginButton").addEventListener("click",()=>loginDialog.showModal());
document.getElementById("closeLogin").addEventListener("click",()=>loginDialog.close());
document.getElementById("loginNotice").addEventListener("click",()=>loginDialog.close());
document.getElementById("languageButton").addEventListener("click",()=>notify("ستتوفر الواجهة الإنجليزية في مرحلة تعدد اللغات."));
if("serviceWorker"in navigator&&location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));