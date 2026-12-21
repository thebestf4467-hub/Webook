import {getApps,initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,doc,collection,query,where,limit,getDocs,getDoc,setDoc,updateDoc,deleteDoc,addDoc,onSnapshot,runTransaction,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
const cfg={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=getApps().length?getApps()[0]:initializeApp(cfg),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let me=null,mode="text",queueStop=null,ownStop=null,matchStop=null,msgStop=null,queueing=false,activeMatch=null,peerUid=null,attempting=false,joining=false;
const esc=s=>String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function status(s){$("randomStatus").textContent=s;const overlay=$("matchOverlayStatus");if(overlay)overlay.textContent=s}
function cleanupListeners(){[queueStop,ownStop,matchStop,msgStop].forEach(f=>{try{f?.()}catch(_){}});queueStop=ownStop=matchStop=msgStop=null}
function showRoom(show){$("randomRoom").hidden=!show;$("randomCancel").hidden=true;$("chatStart").hidden=show}
async function startSearch(){
 let stage="التحقق من تسجيل الدخول";
 status("تم الضغط؛ نتحقق من تسجيل الدخول وإعدادات الحساب…");
 if(!me){status("يجب تسجيل الدخول أولاً.");$("loginOpen")?.click();return}
 if(queueing||activeMatch)return;
 queueing=true;$("chatStart").disabled=true;$("randomCancel").hidden=false;$("matchOverlay").hidden=false;
 try{
  stage="قراءة ملف الحساب";
  const userSnap=await getDoc(doc(db,"wb_users",me.uid));
  if(!userSnap.exists())throw new Error("لم نعثر على ملف حسابك في Firestore.");
  const userData=userSnap.data();
  if(userData.ageConfirmed!==true)throw new Error("تأكيد العمر غير محفوظ في الحساب. سجّل الخروج ثم الدخول مجدداً.");
  stage="قراءة الملف العام";
  let profileSnap=await getDoc(doc(db,"public_profiles",me.uid));
  if(!profileSnap.exists()){
   stage="إنشاء الملف العام";
   await setDoc(doc(db,"public_profiles",me.uid),{uid:me.uid,name:userData.name||me.displayName||"عضو Webook",bio:userData.bio||"",ageConfirmed:true,discoverable:true,status:"active",updatedAt:serverTimestamp()});
   profileSnap=await getDoc(doc(db,"public_profiles",me.uid));
  }
  const profile=profileSnap.data();
  if(profile.ageConfirmed!==true||profile.status!=="active")throw new Error("ملفك العام غير مكتمل أو غير نشط.");
  if(profile.discoverable!==true)throw new Error("فعّل ظهور حسابك من إعدادات الخصوصية أولاً.");
  if(!["text","video"].includes(mode))mode="text";
  status("نبحث عن شخص اختار "+(mode==="video"?"الفيديو":"المحادثة النصية")+"…");
  const ownRef=doc(db,"random_queue",me.uid);
  // Remove any stale queue record first. This forces the next write through
  // the Firestore create rule instead of an update rule on an old schema.
  stage="تنظيف سجل المطابقة السابق";
  const staleQueue=await getDoc(ownRef);
  if(staleQueue.exists()) await deleteDoc(ownRef);
  stage="إنشاء سجل جديد في طابور المطابقة";
  await setDoc(ownRef,{
   uid:me.uid,
   name:me.displayName||profile.name||"عضو Webook",
   mode,
   status:"waiting",
   createdAt:serverTimestamp(),
   updatedAt:serverTimestamp()
  });
  stage="متابعة حالة طابورك";
  ownStop=onSnapshot(ownRef,s=>{const d=s.data();if(d?.status==="paired"&&d.matchId&&!activeMatch)joinMatch(d.matchId).catch(e=>status("تعذر فتح المحادثة: "+e.message))},e=>status("خطأ في متابعة البحث: "+e.message));
  stage="البحث عن مستخدمين منتظرين";
  queueStop=onSnapshot(query(collection(db,"random_queue"),where("status","==","waiting"),limit(40)),snap=>{if(!queueing||attempting)return;const candidate=snap.docs.find(d=>d.id!==me.uid&&d.data().mode===mode&&d.data().status==="waiting");if(candidate)claim(candidate.id).catch(e=>{status("تعذر إتمام المطابقة: "+e.message);console.warn(e)})},e=>status("خطأ في البحث: "+e.message));
 }catch(e){
  console.error("Webook random search:",e);
  queueing=false;$("chatStart").disabled=false;$("randomCancel").hidden=true;$("matchOverlay").hidden=true;
  status("تعذر بدء البحث ("+stage+"): "+(e.code==="permission-denied"?"صلاحيات Firestore رفضت العملية. ": "")+e.message);
 }
}

async function claim(otherUid){
 if(attempting||!queueing||activeMatch)return;attempting=true;
 const ownRef=doc(db,"random_queue",me.uid),otherRef=doc(db,"random_queue",otherUid),matchRef=doc(collection(db,"random_matches"));
 try{
  const paired=await runTransaction(db,async tx=>{
   const [mine,other]=await Promise.all([tx.get(ownRef),tx.get(otherRef)]);
   if(!mine.exists()||!other.exists())return false;
   const a=mine.data(),b=other.data();
   if(a.status!=="waiting"||b.status!=="waiting"||a.mode!==mode||b.mode!==mode||b.uid===me.uid)return false;
      const id=matchRef.id;
   tx.update(ownRef,{status:"paired",matchId:id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.update(otherRef,{status:"paired",matchId:id,matchedBy:me.uid,updatedAt:serverTimestamp()});
   tx.set(matchRef,{participants:[me.uid,otherUid],mode,status:"active",createdBy:me.uid,createdAt:serverTimestamp()});
   return id;
  });
  if(paired)joinMatch(paired);
 }catch(e){console.warn(e);status("تعذر إتمام المطابقة. تحقق من نشر قواعد المطابقة الجديدة.");}
 finally{attempting=false}
}
async function joinMatch(id){
 if(activeMatch||joining||!me)return;
 joining=true;
 try{
  const ref=doc(db,"random_matches",id),snap=await getDoc(ref);
  if(!snap.exists()||!Array.isArray(snap.data().participants)||!snap.data().participants.includes(me.uid))return;
  const match=snap.data(),otherUid=match.participants.find(x=>x!==me.uid);
  if(!otherUid)throw new Error("بيانات المطابقة غير مكتملة.");
  activeMatch=id;peerUid=otherUid;queueing=false;
  cleanupListeners();$("matchOverlay").hidden=true;showRoom(true);$("chatStart").disabled=false;
  let peerName="شخص جديد";
  try{const peer=await getDoc(doc(db,"public_profiles",peerUid));if(peer.exists())peerName=peer.data().name||peerName}catch(e){console.warn("Peer profile unavailable",e)}
  $("randomPeerName").textContent=peerName;status("تم العثور على شخص. استمتع بمحادثة محترمة.");
  $("randomCall").hidden=match.mode!=="video";
  if(match.mode==="video"){
   $("randomMessages").innerHTML='<p class="muted">تم العثور على شريك. يمكنك بدء مكالمة الفيديو الآن.</p>';
   if(me.uid.localeCompare(peerUid)<0){setTimeout(()=>window.startWebookCall?.(peerUid,peerName,true),700)}
  }else{
   $("randomMessages").innerHTML='<p class="muted">ابدأ المحادثة الآن.</p>';
   msgStop=onSnapshot(query(collection(db,"random_matches",id,"messages"),limit(100)),s=>{const msgs=s.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.createdAt?.toMillis?.()||0)-(b.createdAt?.toMillis?.()||0));$("randomMessages").innerHTML=msgs.map(m=>'<div class="random-bubble '+(m.senderUid===me.uid?"mine":"")+'">'+esc(m.text)+'</div>').join("")||'<p class="muted">ابدأ المحادثة الآن.</p>';$("randomMessages").scrollTop=$("randomMessages").scrollHeight},e=>status("تعذر تحميل الرسائل: "+e.message));
  }
  matchStop=onSnapshot(ref,s=>{if(s.exists()&&s.data().status==="ended"){status("انتهت المحادثة.");resetRoom(false)}},e=>status("تعذر متابعة المحادثة: "+e.message));
 }catch(e){
  console.error("Webook join match:",e);
  status("تم العثور على مطابقة لكن تعذر فتحها: "+e.message);
  activeMatch=null;peerUid=null;queueing=false;$("matchOverlay").hidden=true;showRoom(false);$("chatStart").disabled=false;
 }finally{joining=false}
}
async function sendText(e){
 e.preventDefault();const input=$("randomMessageInput"),text=input.value.trim();if(!text||!activeMatch||!me)return;
 const btn=$("randomMessageForm").querySelector("button");btn.disabled=true;
 try{await addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text,createdAt:serverTimestamp()});input.value=""}
 catch(e){status("تعذر إرسال الرسالة: "+e.message)}
 btn.disabled=false;input.focus()
}
async function leaveMatch(){
 if(!activeMatch||!me)return;
 const ref=doc(db,"random_matches",activeMatch);
 await updateDoc(ref,{status:"ended",endedBy:me.uid,endedAt:serverTimestamp()}).catch(()=>{});
 resetRoom(true)
}
function resetRoom(reopen){
 cleanupListeners();activeMatch=null;peerUid=null;queueing=false;attempting=false;joining=false;$("matchOverlay").hidden=true;showRoom(false);$("chatStart").disabled=false;$("randomMessages").innerHTML="";status("انتهت المطابقة. يمكنك البحث عن شخص آخر.");
 if(reopen&&me)startSearch()
}
async function cancelSearch(){
 queueing=false;cleanupListeners();await updateDoc(doc(db,"random_queue",me.uid),{status:"left",updatedAt:serverTimestamp()}).catch(()=>{});$("matchOverlay").hidden=true;
 $("chatStart").disabled=false;$("randomCancel").hidden=true;status("تم إلغاء البحث.")
}
$("chatStart").onclick=startSearch;$("randomCancel").onclick=cancelSearch;$("matchOverlayCancel").onclick=cancelSearch;$("randomLeave").onclick=leaveMatch;$("randomNext").onclick=leaveMatch;$("randomMessageForm").onsubmit=sendText;
$("randomCall").onclick=()=>{if(peerUid)window.startWebookCall?.(peerUid,$("randomPeerName").textContent,true)};
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{mode=b.dataset.mode;document.querySelectorAll("[data-mode]").forEach(x=>x.classList.toggle("active",x.dataset.mode===mode))}));
onAuthStateChanged(auth,u=>{me=u;if(!u){cleanupListeners();queueing=false;activeMatch=null;showRoom(false)}});

// Expose safe actions for the in-call overlay.
window.webookRandomNext=async()=>{if(!activeMatch)return;await leaveMatch();setTimeout(()=>startSearch(),180)};
window.webookCallSendText=async value=>{if(!activeMatch||!me)throw Error("لا توجد محادثة عشوائية نشطة.");await addDoc(collection(db,"random_matches",activeMatch,"messages"),{senderUid:me.uid,text:String(value).slice(0,1000),createdAt:serverTimestamp()})};
