import {getApps,initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,collection,doc,addDoc,setDoc,getDoc,updateDoc,onSnapshot,query,where,limit,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const cfg={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=getApps().length?getApps()[0]:initializeApp(cfg),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);

let me=null,pc=null,local=null,remote=null,current=null,unsubs=[],incomingStop=null,pendingIce=[];
const seen=new Set();
const rtcConfig={iceServers:[
 {urls:["stun:stun.l.google.com:19302","stun:stun1.l.google.com:19302","stun:stun.relay.metered.ca:80"]},
 {urls:"turn:global.relay.metered.ca:80",username:"a026eaff7ebdfb5c724fa18a",credential:"9M/DC3TY3B7RUpWX"},
 {urls:"turn:global.relay.metered.ca:80?transport=tcp",username:"a026eaff7ebdfb5c724fa18a",credential:"9M/DC3TY3B7RUpWX"},
 {urls:"turn:global.relay.metered.ca:443",username:"a026eaff7ebdfb5c724fa18a",credential:"9M/DC3TY3B7RUpWX"},
 {urls:"turns:global.relay.metered.ca:443?transport=tcp",username:"a026eaff7ebdfb5c724fa18a",credential:"9M/DC3TY3B7RUpWX"}
]};

function panel(){
 if($("callPanel"))return;
 const el=document.createElement("section");
 el.id="callPanel";el.className="call-panel";el.hidden=true;
 el.innerHTML='<video id="remoteVideo" class="call-remote" autoplay playsinline></video><div class="call-shade"></div><header class="call-top"><b id="callTitle">اتصال Webook</b><button id="callClose" type="button" aria-label="إغلاق">×</button></header><video id="localVideo" class="call-local" autoplay muted playsinline></video><p id="callStatus" class="call-status">جارٍ الاتصال…</p><div class="call-actions"><button id="callMute" type="button">كتم الصوت</button><button id="callCamera" type="button">إيقاف الكاميرا</button><button id="callEnd" type="button">إنهاء</button><button id="callAccept" type="button" hidden disabled>قبول الاتصال</button><button id="callReject" type="button" hidden>رفض</button></div>';
 document.body.appendChild(el);
 $("callClose").onclick=endCall;
 $("callEnd").onclick=()=>finish("ended");
 $("callReject").onclick=()=>finish("rejected");
 $("callAccept").onclick=acceptCall;
 $("callMute").onclick=()=>{const t=local?.getAudioTracks()[0];if(t)t.enabled=!t.enabled;$("callMute").textContent=t?.enabled?"كتم الصوت":"تشغيل الصوت"};
 $("callCamera").onclick=()=>{const t=local?.getVideoTracks()[0];if(t)t.enabled=!t.enabled;$("callCamera").textContent=t?.enabled?"إيقاف الكاميرا":"تشغيل الكاميرا"};
}
function watch(ref,fn){
 unsubs.push(onSnapshot(ref,fn,e=>{$("callStatus").textContent="تعذر الاتصال: "+e.message}));
}
async function media(video){
 if(!navigator.mediaDevices?.getUserMedia)throw Error("يلزم HTTPS ومتصفح يدعم الكاميرا والميكروفون.");
 return navigator.mediaDevices.getUserMedia({audio:true,video:video?{facingMode:"user"}:false});
}
async function flushIce(){
 if(!pc?.remoteDescription)return;
 const items=pendingIce.splice(0);
 for(const candidate of items){
  try{await pc.addIceCandidate(new RTCIceCandidate(candidate))}
  catch(err){console.warn("Queued ICE candidate failed",err)}
 }
}
function peer(id,caller){
 pc=new RTCPeerConnection(rtcConfig);
 remote=new MediaStream();
 const rv=$("remoteVideo");
 rv.srcObject=remote;rv.autoplay=true;rv.playsInline=true;rv.muted=false;
 pc.ontrack=async e=>{
  if(e.streams?.[0]){
   const stream=e.streams[0];
   stream.getTracks().forEach(t=>{if(!remote.getTracks().some(x=>x.id===t.id))remote.addTrack(t)});
  }else if(!remote.getTracks().some(t=>t.id===e.track.id))remote.addTrack(e.track);
  rv.srcObject=remote;
  try{await rv.play()}catch(err){console.warn("Remote video autoplay pending user gesture",err)}
  $("callStatus").textContent="وصلت وسائط الطرف الآخر";
 };
 pc.onicecandidate=async e=>{
  if(!e.candidate)return;
  try{await addDoc(collection(db,"calls",id,caller?"callerCandidates":"calleeCandidates"),e.candidate.toJSON())}
  catch(err){$("callStatus").textContent="تعذر إرسال بيانات الشبكة: "+err.message}
 };
 pc.onconnectionstatechange=()=>{
  const state=pc?.connectionState;
  if(state==="connected")$("callStatus").textContent="تم الاتصال بنجاح";
  else if(state==="failed")$("callStatus").textContent="فشل ربط الشبكة. يلزم خادم TURN لبعض الشبكات.";
  else if(state==="disconnected")$("callStatus").textContent="انقطع الاتصال مؤقتاً…";
 };
 local?.getTracks().forEach(t=>pc.addTrack(t,local));
}
function listenCandidates(id,side){
 const stop=onSnapshot(collection(db,"calls",id,side),snap=>{
  snap.docChanges().forEach(change=>{
   if(change.type!=="added")return;
   const candidate=change.doc.data();
   if(!pc?.remoteDescription)pendingIce.push(candidate);
   else pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(err=>console.warn("ICE candidate",err));
  });
 },err=>{$("callStatus").textContent="تعذر استقبال بيانات الشبكة: "+err.message});
 unsubs.push(stop);
}
async function startCall(uid,name,video=false){
 if(!me){$("loginOpen")?.click();return}
 if(!uid||uid===me.uid||current)return;
 panel();
 try{
  $("callStatus").textContent="جارٍ طلب إذن الكاميرا والميكروفون…";
  local=await media(video);
  $("localVideo").srcObject=local;
  $("callPanel").hidden=false;
  $("callTitle").textContent=(video?"مكالمة فيديو مع ":"مكالمة صوتية مع ")+(name||"عضو Webook");
  $("callAccept").hidden=$("callReject").hidden=true;
  const profile=await getDoc(doc(db,"public_profiles",uid));
  if(!profile.exists()||profile.data().ageConfirmed!==true||profile.data().status!=="active")throw Error("الحساب غير متاح للمكالمات.");
  const ref=doc(collection(db,"calls"));
  current={id:ref.id,uid,caller:true};
  await setDoc(ref,{caller:me.uid,callee:uid,callerName:me.displayName||"عضو Webook",calleeName:name||"عضو Webook",type:video?"video":"audio",status:"ringing",createdAt:serverTimestamp()});
  peer(ref.id,true);
  const offer=await pc.createOffer();
  await pc.setLocalDescription(offer);
  await updateDoc(ref,{offer:{type:offer.type,sdp:offer.sdp}});
  $("callStatus").textContent="يتم الاتصال بالطرف الآخر…";
  watch(ref,async snap=>{
   if(!snap.exists()||!current||current.id!==ref.id)return;
   const data=snap.data();
   if(["rejected","ended"].includes(data.status)){
    $("callStatus").textContent=data.status==="rejected"?"تم رفض المكالمة":"انتهت المكالمة";
    setTimeout(endCall,900);return;
   }
   if(data.answer&&!pc?.currentRemoteDescription){
    try{await pc.setRemoteDescription(new RTCSessionDescription(data.answer));await flushIce();listenCandidates(ref.id,"calleeCandidates")}
    catch(err){$("callStatus").textContent="تعذر تثبيت الاتصال: "+err.message}
   }
  });
 }catch(e){$("callStatus").textContent=e.message||"تعذر بدء المكالمة.";console.error(e);setTimeout(endCall,2500)}
}

async function acceptCall(){
 if(!current?.incoming||!current.offer||pc)return;
 const call=current;
 try{
  $("callAccept").disabled=true;
  $("callStatus").textContent="جارٍ تشغيل الكاميرا والميكروفون…";
  local=await media(call.type==="video");
  $("localVideo").srcObject=local;
  peer(call.id,false);
  await pc.setRemoteDescription(new RTCSessionDescription(call.offer));
  await flushIce();
  listenCandidates(call.id,"callerCandidates");
  const answer=await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await updateDoc(doc(db,"calls",call.id),{answer:{type:answer.type,sdp:answer.sdp},status:"active"});
  $("callAccept").hidden=$("callReject").hidden=true;
  $("callStatus").textContent="تم قبول المكالمة، جارٍ ربط الصوت والصورة…";
  watch(doc(db,"calls",call.id),snap=>{
   if(snap.exists()&&["ended","rejected"].includes(snap.data().status)){
    $("callStatus").textContent="انتهت المكالمة";
    setTimeout(endCall,900);
   }
  });
 }catch(e){
  $("callStatus").textContent="تعذر قبول المكالمة: "+e.message;
  $("callAccept").disabled=false;
  console.error(e);
 }
}
async function finish(status){
 if(current)await updateDoc(doc(db,"calls",current.id),{status}).catch(()=>{});
 endCall();
}
function endCall(){
 unsubs.forEach(stop=>stop());unsubs=[];pendingIce=[];
 pc?.close();pc=null;
 local?.getTracks().forEach(t=>t.stop());local=null;
 if($("remoteVideo"))$("remoteVideo").srcObject=null;
 if($("localVideo"))$("localVideo").srcObject=null;
 current=null;
 if($("callPanel"))$("callPanel").hidden=true;
}
function listen(uid){
 incomingStop?.();
 incomingStop=onSnapshot(query(collection(db,"calls"),where("callee","==",uid),where("status","==","ringing"),limit(5)),snap=>{
  snap.docChanges().forEach(change=>{
   if(change.type==="removed"||change.type==="deleted")return;
   const data=change.doc.data();
   if(seen.has(change.doc.id)&&current?.id!==change.doc.id)return;
   if(current&&current.id!==change.doc.id)return;
   seen.add(change.doc.id);
   if(!current){
    current={id:change.doc.id,caller:false,incoming:true,type:data.type,offer:data.offer||null};
    panel();
    $("callPanel").hidden=false;
    $("callTitle").textContent=data.type==="video"?"مكالمة فيديو واردة":"مكالمة صوتية واردة";
    $("callStatus").textContent=(data.callerName||"عضو Webook")+" يتصل بك";
    $("callAccept").hidden=$("callReject").hidden=false;
   }else if(current.id===change.doc.id&&data.offer){
    current.offer=data.offer;
   }
   const ready=!!data.offer;
   $("callAccept").disabled=!ready;
   $("callStatus").textContent=ready?(data.callerName||"عضو Webook")+" يتصل بك":"جارٍ تجهيز المكالمة…";
  });
 },err=>console.error("Incoming calls listener",err));
}
function addButtons(){
 document.querySelectorAll("[data-chat-peer],[data-friend]").forEach(b=>{
  const uid=b.dataset.chatPeer||b.dataset.friend;
  if(!uid||b.parentElement?.querySelector('[data-call-for="'+uid+'"]'))return;
  const name=b.dataset.chatName||b.closest(".person-card")?.querySelector(".person-info b")?.textContent||"عضو Webook";
  const audio=document.createElement("button");
  audio.className="person-action";audio.dataset.callFor=uid;audio.textContent="صوتي";audio.type="button";
  audio.onclick=()=>startCall(uid,name,false);
  const video=document.createElement("button");
  video.className="person-action";video.dataset.callFor=uid;video.textContent="فيديو";video.type="button";
  video.onclick=()=>startCall(uid,name,true);
  b.insertAdjacentElement("afterend",audio);audio.insertAdjacentElement("afterend",video);
 });
}
function boot(){
 panel();addButtons();
 new MutationObserver(addButtons).observe(document.body,{childList:true,subtree:true});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",boot);else boot();
onAuthStateChanged(auth,u=>{me=u;incomingStop?.();incomingStop=null;if(u)listen(u.uid);else endCall()});
window.startWebookCall=startCall;
