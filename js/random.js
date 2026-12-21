import {getApps,initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,doc,collection,query,where,limit,getDoc,getDocs,setDoc,updateDoc,addDoc,onSnapshot,runTransaction,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
const cfg={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=getApps().length?getApps()[0]:initializeApp(cfg),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let me=null,mode="text",queueStop=null,ownStop=null,inviteStop=null,outgoingStop=null,matchStop=null,msgStop=null,queueing=false,activeMatch=null,peerUid=null,joining=false;
const skipped=new Set(),outgoingStops=new Map(),profileCache=new Map();let availablePeople=[],currentPersonIndex=0,lastQueueSnapshot=null,renderVersion=0;const invitedPeople=new Set();
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function status(s){$("randomStatus").textContent=s}
function cleanListeners(){[queueStop,ownStop,inviteStop,outgoingStop,matchStop,msgStop].forEach(f=>{try{f?.()}catch(_){}});queueStop=ownStop=inviteStop=outgoingStop=matchStop=msgStop=null;outgoingStops.forEach(f=>f());outgoingStops.clear()}
function showRoom(v){$("randomRoom").hidden=!v}
async function renderWaitlist(snap){
 lastQueueSnapshot=snap;
 const version=++renderVersion,term=($("randomPeopleSearch")?.value||"").trim().toLocaleLowerCase();
 const queue=snap.docs.filter(d=>d.id!==me?.uid&&d.data().mode===mode&&d.data().status==="waiting"&&!skipped.has(d.id)&&!invitedPeople.has(d.id));
 const people=await Promise.all(queue.map(async d=>{
  let p=profileCache.get(d.id);
  if(!p){try{const ps=await getDoc(doc(db,"public_profiles",d.id));p=ps.exists()?ps.data():{uid:d.id,name:d.data().name||"عضو Webook"};}catch(_){p={uid:d.id,name:d.data().name||"عضو Webook"}}profileCache.set(d.id,p)}
  return {doc:d,profile:p};
 }));
 if(version!==renderVersion)return;
 availablePeople=people.filter(({profile:p})=>(p.name||"").toLocaleLowerCase().includes(term)||(p.bio||"").toLocaleLowerCase().includes(term));
 $("waitlistCount").textContent=availablePeople.length+" شخص متاح";
 const rail=$("availablePeopleRail");
 if(rail)rail.innerHTML=availablePeople.length?availablePeople.map(({doc:d,profile:p},i)=>'<button class="unified-person-chip" data-person-index="'+i+'"><span class="unified-person-avatar">'+(p.photoURL?'<img src="'+esc(p.photoURL)+'" alt="">':esc((p.name||"W").slice(0,1)))+'</span><b>'+esc(p.name||"عضو Webook")+'</b><small>متاح</small></button>').join(""):'<div class="waitlist-empty">'+(term?'لا توجد نتائج.':'لا يوجد أشخاص متاحون حالياً.')+'</div>';
 rail?.querySelectorAll("[data-person-index]").forEach(btn=>btn.onclick=()=>{currentPersonIndex=Number(btn.dataset.personIndex);renderWaitlist(snap);$("randomWaitlist")?.scrollIntoView({behavior:"smooth",block:"center"})});

 if(currentPersonIndex>=availablePeople.length)currentPersonIndex=0;
 const host=$("randomWaitlist");
 if(!availablePeople.length){host.innerHTML='<div class="waitlist-empty">'+(term?'لا توجد نتائج تطابق بحثك.':'لا يوجد أشخاص متاحون حالياً.')+'</div>';return}
 const {doc:d,profile:p}=availablePeople[currentPersonIndex],name=esc(p.name||d.data().name||"عضو Webook"),bio=esc(p.bio||"لم يضف نبذة شخصية بعد"),photo=p.photoURL?'<img class="discovery-photo" src="'+esc(p.photoURL)+'" alt="">':'<div class="discovery-placeholder"><span>●</span><small>WEBOOK</small></div>';
 const country=esc(p.country||"عضو Webook"),language=esc(p.language||"متاح للدردشة");
 host.innerHTML='<article class="discovery-person-card"><div class="discovery-photo-wrap">'+photo+'<div class="discovery-shade"></div><div class="discovery-person-info"><h2>'+name+'</h2><p>'+bio+'</p><div class="discovery-meta"><span>'+country+'</span><span>'+language+'</span></div></div></div><div class="discovery-actions"><button class="discovery-skip" id="skipCurrent" aria-label="تخطي">✕</button><button class="discovery-invite" id="inviteCurrent">دعوة <span>➤</span></button><button class="discovery-next" id="nextCurrent" aria-label="الشخص التالي">➜</button></div></article>';
 $("skipCurrent").onclick=()=>{skipped.add(d.id);currentPersonIndex=0;renderWaitlist(snap)};
 $("nextCurrent").onclick=()=>{currentPersonIndex=(currentPersonIndex+1)%availablePeople.length;renderWaitlist(snap)};
 $("inviteCurrent").onclick=async()=>{const b=$("inviteCurrent");b.disabled=true;await sendInvite(d.id);currentPersonIndex=0;if(lastQueueSnapshot)renderWaitlist(lastQueueSnapshot)};
}
function listenOutgoingInvites(){
 outgoingStop=onSnapshot(query(collection(db,"random_invites"),where("sender","==",me.uid),limit(30)),async snap=>{
  const pending=snap.docs.filter(d=>d.data().status==="pending");
  $("outgoingInviteCount").textContent=pending.length+" بانتظار الرد";
  const box=$("outgoingRandomInvites");
  if(!pending.length){box.innerHTML='<div class="waitlist-empty">الدعوات المرسلة ستظهر هنا بانتظار الرد.</div>';return}
  const cards=await Promise.all(pending.map(async d=>{const x=d.data();let p={};try{const s=await getDoc(doc(db,"public_profiles",x.receiver));if(s.exists())p=s.data()}catch(_){}const name=esc(p.name||"عضو Webook"),photo=p.photoURL?'<img src="'+esc(p.photoURL)+'" alt="">':esc((p.name||"W").slice(0,1));return '<article class="unified-person-chip pending-chip"><span class="unified-person-avatar">'+photo+'</span><b>'+name+'</b><small>بانتظار الرد…</small></article>''}));
  box.innerHTML=cards.join("");
 },e=>status("تعذر تحديث الدعوات المرسلة: "+e.message));
}
async function startSearch(){
 if(!me){status("سجّل الدخول أولاً.");$("loginOpen")?.click();return}
 if(queueing||activeMatch)return;
 queueing=true;skipped.clear();invitedPeople.clear();currentPersonIndex=0;$("chatStart").disabled=true;$("randomCancel").hidden=false;
 status("أنت الآن في قائمة الانتظار. اختر شخصاً وأرسل له دعوة.");
 try{
  const profileSnap=await getDoc(doc(db,"public_profiles",me.uid));
  const userSnap=await getDoc(doc(db,"wb_users",me.uid));
  if(!userSnap.exists())throw Error("ملف حسابك غير موجود.");
  if(userSnap.data().ageConfirmed!==true)throw Error("يجب تأكيد العمر قبل استخدام الدردشة.");
  if(!profileSnap.exists()||profileSnap.data().status!=="active"||profileSnap.data().discoverable!==true)throw Error("فعّل ظهور ملفك الشخصي أولاً.");
  const own=doc(db,"random_queue",me.uid);
  await setDoc(own,{uid:me.uid,name:profileSnap.data().name||me.displayName||"عضو Webook",mode,status:"waiting",createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  ownStop=onSnapshot(own,s=>{const d=s.data();if(d?.status==="paired"&&d.matchId)joinMatch(d.matchId).catch(e=>status("تعذر فتح اللقاء: "+e.message))},e=>status("تعذر متابعة حالتك: "+e.message));
  queueStop=onSnapshot(query(collection(db,"random_queue"),where("status","==","waiting"),limit(60)),renderWaitlist,e=>status("تعذر تحميل قائمة الانتظار: "+e.message));
 }catch(e){queueing=false;$("chatStart").disabled=false;$("randomCancel").hidden=true;status(e.message);console.error(e)}
}
async function sendInvite(receiver){
 if(!queueing||!me)return;
 try{
  const existing=await getDoc(doc(db,"random_queue",receiver));
  if(!existing.exists()||existing.data().status!=="waiting"||existing.data().mode!==mode)throw Error("هذا الشخص لم يعد متاحاً.");
  const ref=await addDoc(collection(db,"random_invites"),{sender:me.uid,receiver,mode,status:"pending",createdAt:serverTimestamp()});
  invitedPeople.add(receiver);
  status("تم إرسال الدعوة. ستبقى بالأعلى حتى يرد الطرف الآخر.");
  if(lastQueueSnapshot)renderWaitlist(lastQueueSnapshot);
  const stop=onSnapshot(ref,s=>{const d=s.data();if(!d)return;if(d.status==="accepted"&&d.matchId){stop();outgoingStops.delete(ref.id);joinMatch(d.matchId)}else if(["rejected","cancelled"].includes(d.status)){stop();outgoingStops.delete(ref.id);status("لم يتم قبول الدعوة.")}});
  outgoingStops.set(ref.id,stop);
 }catch(e){status("تعذر إرسال الدعوة: "+e.message)}
}
function listenInvites(){
 inviteStop=onSnapshot(query(collection(db,"random_invites"),where("receiver","==",me.uid),limit(30)),snap=>{
  const pending=snap.docs.filter(d=>d.data().status==="pending");
  $("randomInvitations").hidden=!pending.length;
  $("incomingRandomInvites").innerHTML=pending.map(d=>{const x=d.data();return '<article class="random-invite-card"><div class="waitlist-avatar">W</div><div class="invite-copy"><b>دعوة جديدة للدردشة</b><small>'+(x.mode==="video"?"مكالمة فيديو":"محادثة نصية")+'</small></div><div class="invite-actions"><button class="invite-accept" data-accept="'+d.id+'">قبول</button><button class="invite-reject" data-reject="'+d.id+'">رفض</button></div></article>'}).join("");
  $("incomingRandomInvites").querySelectorAll("[data-accept]").forEach(b=>b.onclick=()=>acceptInvite(b.dataset.accept));
  $("incomingRandomInvites").querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>rejectInvite(b.dataset.reject));
 },e=>console.warn("Invite listener",e));
}
async function rejectInvite(id){
 try{await updateDoc(doc(db,"random_invites",id),{status:"rejected",respondedAt:serverTimestamp()})}catch(e){status("تعذر رفض الدعوة: "+e.message)}
}
async function acceptInvite(id){
 if(!me||joining||activeMatch)return;
 joining=true;
 try{
  const inviteRef=doc(db,"random_invites",id),matchRef=doc(collection(db,"random_matches")),mine=doc(db,"random_queue",me.uid);
  const matchId=await runTransaction(db,async tx=>{
   const [inv,mineSnap]=await Promise.all([tx.get(inviteRef),tx.get(mine)]);
   if(!inv.exists()||inv.data().receiver!==me.uid||inv.data().status!=="pending")throw Error("هذه الدعوة لم تعد متاحة.");
   if(!mineSnap.exists()||mineSnap.data().status!=="waiting")throw Error("ادخل قائمة الانتظار أولاً حتى تقبل الدعوة.");
   const sender=inv.data().sender,other=doc(db,"random_queue",sender),otherSnap=await tx.get(other);
   if(!otherSnap.exists()||otherSnap.data().status!=="waiting"||otherSnap.data().mode!==inv.data().mode)throw Error("الشخص الذي دعاك لم يعد متاحاً.");
   if(mineSnap.data().mode!==inv.data().mode)throw Error("اختر نفس نوع التواصل لقبول الدعوة.");
   const id=matchRef.id;
   tx.update(mine,{status:"paired",matchId:id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.update(other,{status:"paired",matchId:id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.set(matchRef,{participants:[me.uid,sender],mode:inv.data().mode,status:"active",createdBy:me.uid,createdAt:serverTimestamp()});
   tx.update(inviteRef,{status:"accepted",matchId:id,respondedAt:serverTimestamp()});
   return id;
  });
  joining=false;
  await joinMatch(matchId);
 }catch(e){status("تعذر قبول الدعوة: "+e.message);console.error(e)}
 finally{joining=false}
}
async function joinMatch(id){
 if(activeMatch||joining||!me)return;
 joining=true;
 try{
  const ref=doc(db,"random_matches",id),snap=await getDoc(ref);
  if(!snap.exists()||!snap.data().participants?.includes(me.uid))return;
  const match=snap.data();peerUid=match.participants.find(x=>x!==me.uid);if(!peerUid)throw Error("بيانات اللقاء غير مكتملة.");
  activeMatch=id;queueing=false;cleanListeners();$("randomCancel").hidden=true;$("chatStart").disabled=false;showRoom(true);
  let name="شخص جديد";try{const p=await getDoc(doc(db,"public_profiles",peerUid));if(p.exists())name=p.data().name||name}catch(_){}
  $("randomPeerName").textContent=name;status("تم قبول الدعوة. بدأ اللقاء.");
  $("randomCall").hidden=match.mode!=="video";
  if(match.mode==="video"){$("randomMessages").innerHTML='<p class="muted">يمكنك بدء مكالمة الفيديو الآن.</p>';if(me.uid.localeCompare(peerUid)<0)setTimeout(()=>window.startWebookCall?.(peerUid,name,true),700)}
  else{$("randomMessages").innerHTML='<p class="muted">ابدأ المحادثة الآن.</p>';msgStop=onSnapshot(query(collection(db,"random_matches",id,"messages"),limit(100)),s=>{const msgs=s.docs.map(d=>d.data()).sort((a,b)=>(a.createdAt?.toMillis?.()||0)-(b.createdAt?.toMillis?.()||0));$("randomMessages").innerHTML=msgs.map(m=>'<div class="random-bubble '+(m.senderUid===me.uid?"mine":"")+'">'+esc(m.text)+'</div>').join("")||'<p class="muted">ابدأ المحادثة الآن.</p>';$("randomMessages").scrollTop=$("randomMessages").scrollHeight},e=>status("تعذر تحميل الرسائل: "+e.message))}
  matchStop=onSnapshot(ref,s=>{if(s.exists()&&s.data().status==="ended"){status("انتهى اللقاء.");resetRoom(false)}},e=>console.warn(e));
 }catch(e){activeMatch=null;peerUid=null;status("تعذر فتح اللقاء: "+e.message);showRoom(false)}finally{joining=false}
}
async function sendText(e){e.preventDefault();const input=$("randomMessageInput"),value=input.value.trim();if(!value||!activeMatch||!me)return;const btn=$("randomMessageForm").querySelector("button");btn.disabled=true;try{await addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text:value,createdAt:serverTimestamp()});input.value=""}catch(e){status("تعذر إرسال الرسالة: "+e.message)}btn.disabled=false;input.focus()}
async function leaveMatch(){if(!activeMatch||!me)return;await updateDoc(doc(db,"random_matches",activeMatch),{status:"ended",endedBy:me.uid,endedAt:serverTimestamp()}).catch(()=>{});resetRoom(false)}
function resetRoom(){cleanListeners();activeMatch=null;peerUid=null;queueing=false;joining=false;showRoom(false);$("randomMessages").innerHTML="";$("chatStart").disabled=false;status("انتهى اللقاء. يمكنك دخول قائمة الانتظار مجدداً.")}
async function cancelSearch(){queueing=false;cleanListeners();await updateDoc(doc(db,"random_queue",me.uid),{status:"left",updatedAt:serverTimestamp()}).catch(()=>{});$("randomCancel").hidden=true;$("chatStart").disabled=false;status("أصبحت غير ظاهر في قائمة الانتظار.");$("waitlistCount").textContent="0 متصل";$("randomWaitlist").innerHTML='<div class="waitlist-empty">أنت خارج قائمة الانتظار.</div>'}
$("chatStart").onclick=startSearch;
$("openRandomSearch")?.addEventListener("click",()=>{$("randomSearchDialog").showModal();$("realPeopleSearchInput").focus()});
let realSearchTimer=null,realSearchVersion=0;
$("realPeopleSearchInput")?.addEventListener("input",()=>{
 clearTimeout(realSearchTimer);
 const term=$("realPeopleSearchInput").value.trim().toLocaleLowerCase(),version=++realSearchVersion;
 const results=$("realSearchResults"),label=$("realSearchStatus");
 if(!term){results.innerHTML="";label.textContent="اكتب للبحث في الحسابات العامة المتاحة.";return}
 label.textContent="جارٍ البحث في الحسابات العامة…";
 realSearchTimer=setTimeout(async()=>{
  try{
   const snap=await getDocs(query(collection(db,"public_profiles"),where("discoverable","==",true),limit(100)));
   if(version!==realSearchVersion)return;
   const found=snap.docs.filter(d=>d.id!==me?.uid).map(d=>({id:d.id,p:d.data()})).filter(x=>(x.p.status==="active"&&x.p.ageConfirmed===true)&&((x.p.name||"").toLocaleLowerCase().includes(term)||(x.p.bio||"").toLocaleLowerCase().includes(term))).slice(0,30);
   label.textContent=found.length?("نتائج البحث: "+found.length):"لم نعثر على أشخاص بهذا الاسم أو الوصف.";
   results.innerHTML=found.map(x=>'<button class="real-search-result" data-uid="'+esc(x.id)+'"><span class="unified-person-avatar">'+(x.p.photoURL?'<img src="'+esc(x.p.photoURL)+'" alt="">':esc((x.p.name||"W").slice(0,1)))+'</span><span><b>'+esc(x.p.name||"عضو Webook")+'</b><small>'+esc(x.p.bio||"لا توجد نبذة")+'</small></span><em>عرض</em></button>').join("");
   results.querySelectorAll("[data-uid]").forEach(btn=>btn.onclick=async()=>{
    const uid=btn.dataset.uid;
    $("randomSearchDialog").close();
    if(!queueing){status("ابدأ الاكتشاف أولاً حتى تتمكن من إرسال دعوة.");$("chatStart")?.scrollIntoView({behavior:"smooth",block:"center"});return}
    const ix=availablePeople.findIndex(x=>x.doc.id===uid);
    if(ix>=0){currentPersonIndex=ix;if(lastQueueSnapshot)renderWaitlist(lastQueueSnapshot);$("randomWaitlist")?.scrollIntoView({behavior:"smooth",block:"center"});return}
    status("هذا الشخص موجود في الحسابات العامة لكنه ليس ضمن قائمة المنتظرين حالياً. لا يمكن إرسال دعوة إليه الآن.");
   });
  }catch(e){label.textContent="تعذر البحث: "+e.message;results.innerHTML=""}
 },300);
});$("randomCancel").onclick=cancelSearch;$("randomLeave").onclick=leaveMatch;$("randomNext").onclick=leaveMatch;$("randomMessageForm").onsubmit=sendText;
$("randomCall").onclick=()=>{if(peerUid)window.startWebookCall?.(peerUid,$("randomPeerName").textContent,true)};
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{mode=b.dataset.mode;document.querySelectorAll("[data-mode]").forEach(x=>x.classList.toggle("active",x.dataset.mode===mode));if(queueing)status("غيّرت نوع التواصل. أوقف الظهور ثم ادخل مجدداً لتحديث القائمة.")}));
onAuthStateChanged(auth,u=>{me=u;cleanListeners();if(!u){queueing=false;activeMatch=null;showRoom(false);return}listenInvites();listenOutgoingInvites()});
window.webookRandomNext=leaveMatch;
window.webookCallSendText=async value=>{if(!activeMatch||!me)throw Error("لا توجد محادثة عشوائية نشطة.");await addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text:String(value).slice(0,1000),createdAt:serverTimestamp()})};
