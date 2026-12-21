import {getApps,initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,doc,collection,query,where,limit,getDoc,getDocs,setDoc,updateDoc,onSnapshot,runTransaction,serverTimestamp,orderBy} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
const cfg={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=getApps().length?getApps()[0]:initializeApp(cfg),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let me=null,mode="text",queueing=false,matching=false,activeMatch=null,peerUid=null,queueUnsub=null,ownUnsub=null,matchUnsub=null,msgUnsub=null,people=[],selectedUid=null;
const esc=s=>String(s||"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const setStatus=s=>{if($("randomStatus"))$("randomStatus").textContent=s};
const stop=(k)=>{try{k?.()}catch(_){}};
function stopListeners(){[queueUnsub,ownUnsub,matchUnsub,msgUnsub].forEach(stop);queueUnsub=ownUnsub=matchUnsub=msgUnsub=null}
function showRoom(v){$("randomRoom").hidden=!v}
function setSearchUI(v){document.querySelector("#view-chat")?.classList.toggle("match-searching",v);$("availablePeopleSection").hidden=!v;$("chatStart").disabled=v;$("randomCancel").hidden=!v}
async function profile(uid){const s=await getDoc(doc(db,"public_profiles",uid));return s.exists()?s.data():null}
function renderPeople(snap){
 people=snap.docs.filter(d=>d.id!==me?.uid&&d.data().mode===mode&&d.data().status==="waiting").map(d=>({uid:d.id,data:d.data()}));
 $("waitlistCount").textContent=people.length+" متاح";
 $("availablePeopleRail").innerHTML=people.length?people.map(p=>'<button class="match-clean-person" type="button" data-peer="'+p.uid+'"><span class="match-clean-avatar">'+esc((p.data.name||"W").slice(0,1))+'</span><span class="match-clean-person-copy"><b>'+esc(p.data.name||"عضو Webook")+'</b><small>متاح الآن · '+(mode==="video"?"فيديو":"نص")+'</small></span><span class="match-clean-person-arrow">اتصال ←</span></button>').join(""):'<p class="match-clean-empty">لا يوجد أشخاص متاحون بهذا النوع حالياً. سنبحث عنهم تلقائياً.</p>';
 $("availablePeopleRail").querySelectorAll("[data-peer]").forEach(b=>b.onclick=()=>connectTo(b.dataset.peer));
}
async function startSearch(){
 if(!me){setStatus("سجّل الدخول أولاً.");$("loginOpen")?.click();return}
 if(queueing||activeMatch)return;
 try{
  const [u,p]=await Promise.all([getDoc(doc(db,"wb_users",me.uid)),profile(me.uid)]);
  if(!u.exists()||u.data().ageConfirmed!==true||!p||p.ageConfirmed!==true||p.status!=="active"||p.discoverable!==true)throw Error("أكمل ملفك الشخصي وفعّل تأكيد العمر وإمكانية الظهور أولاً.");
  queueing=true;setSearchUI(true);setStatus("أنت ظاهر الآن. اختر شخصاً متاحاً أو انتظر ظهور أحد.");
  await setDoc(doc(db,"random_queue",me.uid),{uid:me.uid,name:p.name||me.displayName||"عضو Webook",mode,status:"waiting",createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  ownUnsub=onSnapshot(doc(db,"random_queue",me.uid),s=>{const d=s.data();if(d?.status==="paired"&&d.matchId)openMatch(d.matchId).catch(e=>setStatus(e.message))});
  queueUnsub=onSnapshot(query(collection(db,"random_queue"),where("status","==","waiting"),limit(80)),renderPeople,e=>setStatus("خطأ بقراءة قائمة المتاحين: "+e.message));
 }catch(e){queueing=false;setSearchUI(false);setStatus(e.message);console.error(e)}
}
async function connectTo(uid){
 if(!queueing||matching||!me||uid===me.uid)return;
 matching=true;setStatus("جارٍ إنشاء اتصال آمن…");
 try{
  const mine=doc(db,"random_queue",me.uid),other=doc(db,"random_queue",uid),matchRef=doc(collection(db,"random_matches"));
  const id=await runTransaction(db,async tx=>{
   const [a,b]=await Promise.all([tx.get(mine),tx.get(other)]);
   if(!a.exists()||a.data().status!=="waiting"||a.data().mode!==mode)throw Error("انتهى انتظارك. ابدأ المطابقة مجدداً.");
   if(!b.exists()||b.data().status!=="waiting"||b.data().mode!==mode)throw Error("هذا الشخص لم يعد متاحاً. اختر شخصاً آخر.");
   const otherProfile=await tx.get(doc(db,"public_profiles",uid));
   if(!otherProfile.exists()||otherProfile.data().status!=="active"||otherProfile.data().ageConfirmed!==true||otherProfile.data().discoverable!==true)throw Error("هذا الحساب لم يعد متاحاً.");
   const participants=[me.uid,uid];
   tx.update(mine,{status:"paired",matchId:matchRef.id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.update(other,{status:"paired",matchId:matchRef.id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.set(matchRef,{participants,mode,status:"active",createdBy:me.uid,createdAt:serverTimestamp()});
   return matchRef.id;
  });
  await openMatch(id);
 }catch(e){setStatus(e.message);console.warn("Match attempt",e)}
 finally{matching=false}
}
async function openMatch(id){
 if(activeMatch||!me)return;
 const ref=doc(db,"random_matches",id),s=await getDoc(ref);
 if(!s.exists()||!s.data().participants?.includes(me.uid))return;
 const d=s.data();activeMatch=id;queueing=false;stopListeners();setSearchUI(false);showRoom(true);
 peerUid=d.participants.find(x=>x!==me.uid);
 let p=null;try{p=await profile(peerUid)}catch(_){}
 const name=p?.name||"عضو Webook";$("randomPeerName").textContent=name;setStatus("تم الربط بنجاح. يمكنكما البدء.");
 $("randomCall").hidden=d.mode!=="video";
 if(d.mode==="video"){
  $("randomMessages").innerHTML='<p class="muted">تم العثور على شريك للمكالمة. اضغط بدء مكالمة الفيديو.</p>';
 }else{
  $("randomMessages").innerHTML="";
  msgUnsub=onSnapshot(query(collection(db,"random_matches",id,"messages"),limit(100)),snap=>{
   const rows=snap.docs.map(x=>x.data()).sort((a,b)=>(a.createdAt?.toMillis?.()||0)-(b.createdAt?.toMillis?.()||0));
   $("randomMessages").innerHTML=rows.map(m=>'<div class="random-bubble '+(m.senderUid===me.uid?"mine":"")+'">'+esc(m.text)+'</div>').join("")||'<p class="muted">ابدأ المحادثة الآن.</p>';
   $("randomMessages").scrollTop=$("randomMessages").scrollHeight;
  },e=>setStatus("تعذر تحميل الرسائل: "+e.message));
 }
 matchUnsub=onSnapshot(ref,snap=>{if(snap.exists()&&snap.data().status==="ended")resetRoom("انتهى اللقاء من الطرف الآخر.")});
}
async function sendText(e){
 e.preventDefault();const input=$("randomMessageInput"),value=input.value.trim();if(!value||!activeMatch||!me)return;
 const btn=$("randomMessageForm").querySelector("button");btn.disabled=true;
 try{await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js").then(({addDoc})=>addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text:value.slice(0,1000),createdAt:serverTimestamp()}));input.value=""}
 catch(e){setStatus("تعذر إرسال الرسالة: "+e.message)}finally{btn.disabled=false;input.focus()}
}
async function cancelSearch(){
 if(!me)return;queueing=false;stopListeners();setSearchUI(false);
 await updateDoc(doc(db,"random_queue",me.uid),{status:"left",updatedAt:serverTimestamp()}).catch(()=>{});
 $("waitlistCount").textContent="0 متاح";$("availablePeopleRail").innerHTML="";setStatus("تم إيقاف المطابقة.");
}
async function leaveMatch(){
 if(!activeMatch||!me)return;
 await updateDoc(doc(db,"random_matches",activeMatch),{status:"ended",endedBy:me.uid,endedAt:serverTimestamp()}).catch(()=>{});
 resetRoom("أنهيت اللقاء.");
}
function resetRoom(message){
 stopListeners();activeMatch=null;peerUid=null;queueing=false;showRoom(false);$("randomMessages").innerHTML="";$("chatStart").disabled=false;setSearchUI(false);setStatus(message||"يمكنك بدء مطابقة جديدة.");
}
$("chatStart").onclick=startSearch;$("randomCancel").onclick=cancelSearch;$("randomLeave").onclick=leaveMatch;$("randomNext").onclick=leaveMatch;$("randomMessageForm").onsubmit=sendText;
$("randomCall").onclick=()=>{if(peerUid)window.startWebookCall?.(peerUid,$("randomPeerName").textContent,true)};
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{if(queueing){setStatus("أوقف المطابقة أولاً لتغيير نوع التواصل.");return}mode=b.dataset.mode;document.querySelectorAll("[data-mode]").forEach(x=>x.classList.toggle("active",x.dataset.mode===mode))}));
onAuthStateChanged(auth,u=>{stopListeners();me=u;if(!u){queueing=false;activeMatch=null;setSearchUI(false);showRoom(false)}});
window.webookRandomNext=leaveMatch;
window.webookCallSendText=async value=>{if(!activeMatch||!me)throw Error("لا توجد مطابقة نشطة.");const {addDoc}=await import("https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js");await addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text:String(value).slice(0,1000),createdAt:serverTimestamp()})};
