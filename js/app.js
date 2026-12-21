import {getApps,initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,updateProfile,signOut} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,doc,setDoc,getDoc,serverTimestamp,collection,query,where,limit,getDocs,addDoc,updateDoc,deleteDoc,onSnapshot} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import {getStorage,ref as storageRef,uploadBytes,getDownloadURL} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-storage.js";
const config={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=getApps().length?getApps()[0]:initializeApp(config),auth=getAuth(app),db=getFirestore(app),storage=getStorage(app),$=id=>document.getElementById(id);
let mode="text",authMode="login",user=null,ageAccepted=false,toastTimer,reportTarget=null,profileData=null;
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),3200)}
function go(view){document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+view));document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));if(view==="discover")loadPeople();if(view==="messages")loadConnections();if(view==="home"){loadStories();loadFeed()}window.scrollTo({top:0,behavior:"smooth"})}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{mode=b.dataset.mode;document.querySelectorAll(".mode").forEach(x=>x.classList.toggle("active",x.dataset.mode===mode))}));
function openAuth(which="login"){authMode=which;document.querySelectorAll("[data-auth]").forEach(b=>b.classList.toggle("active",b.dataset.auth===which));$("nameWrap").hidden=which!=="signup";$("displayName").required=which==="signup";$("authHeading").textContent=which==="signup"?"أنشئ حسابك في Webook":"أهلاً بك من جديد";$("authDescription").textContent=which==="signup"?"خطوة واحدة لتبدأ التواصل.":"سجّل الدخول لتكمل رحلتك.";$("ageSignupWrap").hidden=which!=="signup";$("ageSignupCheck").required=which==="signup";$("ageSignupCheck").checked=false;$("authSubmit").textContent=which==="signup"?"إنشاء الحساب":"تسجيل الدخول";$("authError").textContent="";$("authDialog").showModal()}
$("loginOpen").onclick=()=>openAuth();$("profileAuth").onclick=()=>openAuth();$("profileOpen").onclick=()=>go("profile");
document.querySelectorAll("[data-auth]").forEach(b=>b.onclick=()=>openAuth(b.dataset.auth));
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
async function startChat(){go("chat");if(!user){openAuth("signup");toast("أنشئ حساباً أولاً.");return}document.getElementById("chatStart")?.click()}
$("startRandom").onclick=startChat;
$("ageContinue").onclick=async()=>{if(!$("ageCheck").checked){toast("يرجى تأكيد أن عمرك 18 عاماً أو أكثر.");return}try{await updateDoc(doc(db,"wb_users",user.uid),{ageConfirmed:true,updatedAt:serverTimestamp()});await setDoc(doc(db,"public_profiles",user.uid),{uid:user.uid,name:user.displayName||"عضو Webook",bio:profileData?.bio||"",ageConfirmed:true,discoverable:true,status:"active",updatedAt:serverTimestamp()},{merge:true});ageAccepted=true;profileData={...(profileData||{}),ageConfirmed:true};$("ageSettingsToggle").checked=true;$("ageSettingsState").textContent="مفعّل";$("ageDialog").close();toast("تم تفعيل ميزات 18+ في حسابك.");}catch(e){toast("تعذر حفظ الإقرار. انشر قواعد Firestore الجديدة أولاً.")}};
$("filterToggle").onclick=()=>$("filterPanel").hidden=!$("filterPanel").hidden;
$("peopleSearch").addEventListener("input",()=>loadPeople());
$("completeProfile").onclick=()=>{if(!user){openAuth("signup");return}openProfileEditor()};
async function openProfileEditor(){if(!user){openAuth();return}const p=await getDoc(doc(db,"wb_users",user.uid));profileData=p.exists()?p.data():{};$("editName").value=user.displayName||"";$("editBio").value=profileData.bio||"";$("profilePreview").src=profileData.photoURL||user.photoURL||"";$("profilePreview").hidden=!$("profilePreview").src;$("profilePhoto").value="";$("profileDialog").showModal()}
$("profilePhoto").onchange=()=>{const f=$("profilePhoto").files[0];if(!f)return;if(!f.type.startsWith("image/")||f.size>5*1024*1024){toast("اختر صورة أقل من 5MB.");$("profilePhoto").value="";return}$("profilePreview").src=URL.createObjectURL(f);$("profilePreview").hidden=false};
$("editProfile").onclick=openProfileEditor;
 $("ageSettingsToggle").onchange=async()=>{
  if(!user){$("ageSettingsToggle").checked=false;openAuth();return}
  if($("ageSettingsToggle").checked){
   $("ageCheck").checked=false;$("ageDialog").showModal();return;
  }
  try{
   await updateDoc(doc(db,"wb_users",user.uid),{ageConfirmed:false,updatedAt:serverTimestamp()});
   await deleteDoc(doc(db,"public_profiles",user.uid));
   profileData={...(profileData||{}),ageConfirmed:false};
   $("ageSettingsState").textContent="متوقف";
   toast("تم إيقاف ميزات 18+ لهذا الحساب.");
  }catch(e){$("ageSettingsToggle").checked=true;toast("تعذر إيقاف تأكيد العمر: "+e.message)}
 };
$("profileForm").onsubmit=async e=>{e.preventDefault();if(!user)return;const name=$("editName").value.trim(),bio=$("editBio").value.trim();try{let photoURL=profileData?.photoURL||user.photoURL||"";const file=$("profilePhoto").files[0];if(file){if(!file.type.startsWith("image/")||file.size>5*1024*1024)throw new Error("الصورة يجب أن تكون أقل من 5MB.");const path="profile-images/"+user.uid+"/avatar-"+Date.now();const up=await uploadBytes(storageRef(storage,path),file,{contentType:file.type});photoURL=await getDownloadURL(up.ref)}await updateProfile(user,{displayName:name,photoURL});await setDoc(doc(db,"wb_users",user.uid),{name,bio,photoURL,updatedAt:serverTimestamp()},{merge:true});if(profileData?.ageConfirmed)await setDoc(doc(db,"public_profiles",user.uid),{uid:user.uid,name,bio,photoURL,ageConfirmed:true,discoverable:$("discoverableToggle").checked,status:"active",updatedAt:serverTimestamp()},{merge:true});$("profileDialog").close();toast("تم تحديث ملفك وصورتك.");refreshUser(user);if(document.querySelector("#view-discover.active"))loadPeople()}catch(err){$("profileError").textContent=err.message||"تعذر حفظ الملف. تأكد من تفعيل Firebase Storage ونشر قواعده."}};
$("authForm").onsubmit=async e=>{e.preventDefault();$("authSubmit").disabled=true;$("authError").textContent="";let stage="التحقق من البيانات";try{const email=$("email").value.trim(),password=$("password").value;let c;if(authMode==="signup"){const name=$("displayName").value.trim();if(name.length<2)throw new Error("اكتب اسماً من حرفين على الأقل.");if(!$("ageSignupCheck").checked)throw new Error("يجب تأكيد أن عمرك 18 عاماً أو أكثر لإنشاء الحساب.");stage="إنشاء حساب المصادقة";c=await createUserWithEmailAndPassword(auth,email,password);stage="حفظ الاسم";await updateProfile(c.user,{displayName:name});stage="إنشاء ملف المستخدم في Firestore";await setDoc(doc(db,"wb_users",c.user.uid),{uid:c.user.uid,name,email:c.user.email,bio:"",ageConfirmed:true,status:"active",createdAt:serverTimestamp()});stage="إنشاء الملف العام";await setDoc(doc(db,"public_profiles",c.user.uid),{uid:c.user.uid,name,bio:"",ageConfirmed:true,discoverable:true,status:"active",updatedAt:serverTimestamp()});ageAccepted=true}else{stage="تسجيل الدخول";c=await signInWithEmailAndPassword(auth,email,password);const ref=doc(db,"wb_users",c.user.uid);stage="قراءة ملف المستخدم";const existing=await getDoc(ref);if(!existing.exists()){stage="إنشاء ملف المستخدم المفقود";await setDoc(ref,{uid:c.user.uid,name:c.user.displayName||"عضو Webook",email:c.user.email,bio:"",ageConfirmed:false,status:"active",createdAt:serverTimestamp()})}else if(existing.data().ageConfirmed===true){stage="التحقق من الملف العام";const pub=await getDoc(doc(db,"public_profiles",c.user.uid));if(!pub.exists()){stage="إنشاء الملف العام";await setDoc(doc(db,"public_profiles",c.user.uid),{uid:c.user.uid,name:existing.data().name||c.user.displayName||"عضو Webook",bio:existing.data().bio||"",ageConfirmed:true,discoverable:true,status:"active",updatedAt:serverTimestamp()})}}}$("authDialog").close();toast("تم تسجيل الدخول بنجاح.");}catch(err){console.error("Webook auth failure",stage,err);const m={"auth/email-already-in-use":"هذا البريد مسجل مسبقاً. اختر تسجيل الدخول.","auth/invalid-credential":"البريد أو كلمة المرور غير صحيحة.","auth/weak-password":"كلمة المرور يجب أن تكون 8 أحرف على الأقل.","auth/network-request-failed":"تحقق من اتصال الإنترنت."};$("authError").textContent=(m[err.code]||err.message||"حدث خطأ غير متوقع.")+" [المرحلة: "+stage+" | "+(err.code||"no-code")+"]"}finally{$("authSubmit").disabled=false}};
function refreshUser(u){user=u;$("loginOpen").hidden=!!u;$("profileOpen").textContent=u?(u.displayName||"U").slice(0,1).toUpperCase():"W";$("profileAvatar").textContent=u?(u.displayName||"U").slice(0,1).toUpperCase():"W";$("profileAvatar").style.backgroundImage=u?.photoURL?`url("${u.photoURL}")`:"";$("profileAvatar").classList.toggle("has-photo",!!u?.photoURL);$("profileName").textContent=u?.displayName||"عضو Webook";$("profileEmail").textContent=u?.email||"سجّل الدخول لإدارة ملفك";$("profileAuth").hidden=!!u;$("signOut").hidden=!u;if(!u){$("discoverableToggle").checked=false;profileData=null;$("ageSettingsState").textContent="سجّل الدخول";$("ageSettingsToggle").checked=false}else getDoc(doc(db,"wb_users",u.uid)).then(async s=>{profileData=s.exists()?s.data():{};$("ageSettingsState").textContent=profileData.ageConfirmed===true?"مفعّل":"متوقف";$("ageSettingsToggle").checked=profileData.ageConfirmed===true;const pub=await getDoc(doc(db,"public_profiles",u.uid));$("discoverableToggle").checked=pub.exists()&&pub.data().discoverable===true}).catch(()=>{$("ageSettingsState").textContent="تعذر التحقق"})}
onAuthStateChanged(auth,u=>{if(stopNoticeListener){stopNoticeListener();stopNoticeListener=null}user=u;refreshUser(u);if(u&&document.querySelector("#view-discover.active"))loadPeople();if(u){loadStories();loadFeed()}if(u&&"Notification"in window&&Notification.permission==="granted")startNoticeListener()});
$("signOut").onclick=async()=>{await signOut(auth);toast("تم تسجيل الخروج.")};
function safe(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadPeople(){const box=$("peopleList");if(!box)return;if(!user){box.innerHTML='<div class="empty-state tall"><span>⌕</span><b>سجّل الدخول لاكتشاف الأشخاص</b><p>الحسابات العامة لا تظهر للزوار.</p></div>';return}box.innerHTML='<div class="loading-state">جارٍ تحميل الحسابات…</div>';try{const snap=await getDocs(query(collection(db,"public_profiles"),where("discoverable","==",true),limit(40)));const term=$("peopleSearch").value.trim().toLocaleLowerCase();const [blocked,requests]=await Promise.all([getDocs(collection(db,"wb_users",user.uid,"blocked")),getDocs(query(collection(db,"friend_requests"),where("from","==",user.uid),limit(100)))]);const blockedIds=new Set(blocked.docs.map(d=>d.id));const requestStatus=new Map(requests.docs.map(d=>[d.data().to,d.data().status]));const people=snap.docs.map(d=>d.data()).filter(p=>p.uid!==user.uid&&!blockedIds.has(p.uid)&&((p.name||"").toLocaleLowerCase().includes(term)||(p.bio||"").toLocaleLowerCase().includes(term)));if(!people.length){box.innerHTML='<div class="empty-state tall"><span>⌕</span><b>لا توجد حسابات مطابقة حالياً</b><p>ادعُ أصدقاءك للانضمام إلى Webook.</p></div>';return}box.innerHTML=people.map(p=>'<article class="person-card"><div class="person-avatar">'+safe((p.name||"W").slice(0,1))+'</div><div class="person-info"><b>'+safe(p.name||"عضو Webook")+'</b><p>'+safe(p.bio||"لم يضف نبذة بعد")+'</p></div><button class="person-action" data-friend="'+safe(p.uid)+'" '+(requestStatus.has(p.uid)?"disabled":"")+'>'+((requestStatus.get(p.uid)==="accepted")?"صديق":requestStatus.get(p.uid)==="pending"?"تم الإرسال":"إضافة")+'</button><button class="person-more" data-block="'+safe(p.uid)+'" data-name="'+safe(p.name||"عضو Webook")+'" aria-label="حظر">⊘</button><button class="person-more" data-report="'+safe(p.uid)+'" aria-label="إبلاغ">⋯</button></article>').join("");box.querySelectorAll("[data-friend]").forEach(b=>b.onclick=()=>sendFriendRequest(b.dataset.friend,b));box.querySelectorAll("[data-report]").forEach(b=>b.onclick=()=>{reportTarget=b.dataset.report;$("reportDialog").showModal()});box.querySelectorAll("[data-block]").forEach(b=>b.onclick=()=>blockUser(b.dataset.block,b.dataset.name))}catch(e){box.innerHTML='<div class="empty-state"><b>تعذر تحميل الأشخاص</b><p>تأكد من نشر قواعد Firestore المحدثة.</p></div>'}}
async function loadConnections(){
 const incoming=$("incomingRequests"),friendsBox=$("friendsList");
 if(!incoming||!friendsBox)return;
 if(!user){incoming.innerHTML='<div class="empty-state"><b>سجّل الدخول لعرض طلباتك</b></div>';friendsBox.innerHTML='<div class="empty-state"><b>سجّل الدخول لعرض أصدقائك</b></div>';return}
 incoming.innerHTML='<div class="loading-state">جارٍ تحميل الطلبات…</div>';
 friendsBox.innerHTML='<div class="loading-state">جارٍ تحميل الأصدقاء…</div>';
 try{
  const [inSnap,outSnap]=await Promise.all([
   getDocs(query(collection(db,"friend_requests"),where("to","==",user.uid),limit(100))),
   getDocs(query(collection(db,"friend_requests"),where("from","==",user.uid),limit(100)))
  ]);
  const requests=inSnap.docs.filter(d=>d.data().status==="pending");
  if(!requests.length)incoming.innerHTML='<div class="empty-state"><span>♧</span><b>لا توجد طلبات واردة</b><p>سنضع الطلبات الجديدة هنا.</p></div>';
  else incoming.innerHTML=requests.map(d=>{const v=d.data();return '<article class="person-card"><div class="person-avatar">W</div><div class="person-info"><b>مستخدم Webook</b><p>يرغب بإضافتك إلى الأصدقاء</p></div><button class="person-action" data-accept="'+safe(d.id)+'">قبول</button><button class="person-more" data-reject="'+safe(d.id)+'" aria-label="رفض">×</button></article>'}).join("");
  incoming.querySelectorAll("[data-accept]").forEach(b=>b.onclick=()=>respondFriendRequest(b.dataset.accept,"accepted",b));
  incoming.querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>respondFriendRequest(b.dataset.reject,"rejected",b));
  const acceptedIncoming=inSnap.docs.filter(d=>d.data().status==="accepted");
  const acceptedOutgoing=outSnap.docs.filter(d=>d.data().status==="accepted");
  const ids=[...new Set([...acceptedIncoming.map(d=>d.data().from),...acceptedOutgoing.map(d=>d.data().to)])];
  if(!ids.length){friendsBox.innerHTML='<div class="empty-state"><span>◎</span><b>لا توجد صداقات بعد</b><p>عندما تقبل طلباً أو يقبلك شخص، سيظهر هنا.</p></div>';return}
  const cards=await Promise.all(ids.map(async uid=>{let name="عضو Webook";try{const p=await getDoc(doc(db,"public_profiles",uid));if(p.exists())name=p.data().name||name}catch(_){}return '<article class="person-card"><div class="person-avatar">'+safe(name.slice(0,1))+'</div><div class="person-info"><b>'+safe(name)+'</b><p>صديق في Webook</p></div><button class="person-action" data-chat-peer="'+safe(uid)+'" data-chat-name="'+safe(name)+'">مراسلة</button></article>'}));
  friendsBox.innerHTML=cards.join("");
 }catch(e){
  incoming.innerHTML='<div class="empty-state"><b>تعذر تحميل الطلبات</b><p>تحقق من قواعد Firestore واتصالك.</p></div>';
  friendsBox.innerHTML='<div class="empty-state"><b>تعذر تحميل الأصدقاء</b></div>';
 }
}
async function respondFriendRequest(id,status,button){
 if(!user)return;button.disabled=true;
 try{await updateDoc(doc(db,"friend_requests",id),{status});toast(status==="accepted"?"تم قبول طلب الصداقة.":"تم رفض طلب الصداقة.");await loadConnections()}
 catch(e){toast("تعذر تحديث الطلب. تأكد أن القواعد المنشورة تسمح للمستلم بالرد.");button.disabled=false}
}
$("refreshConnections").onclick=loadConnections;
async function sendFriendRequest(to,button){if(!user)return;button.disabled=true;try{const existing=await getDocs(query(collection(db,"friend_requests"),where("from","==",user.uid),limit(100)));if(existing.docs.some(d=>d.data().to===to&&d.data().status==="pending")){toast("أرسلت طلباً لهذا الشخص مسبقاً.");return}await addDoc(collection(db,"friend_requests"),{from:user.uid,to,status:"pending",createdAt:serverTimestamp()});button.textContent="تم الإرسال";toast("تم إرسال طلب الصداقة.");}catch(e){toast("تعذر إرسال الطلب. تحقق من قواعد Firestore.")}finally{button.disabled=false}}
$("reportForm").onsubmit=async e=>{e.preventDefault();if(!user||!reportTarget)return;try{await addDoc(collection(db,"reports"),{reporterUid:user.uid,targetUid:reportTarget,reason:$("reportReason").value,details:$("reportDetails").value.trim(),status:"open",createdAt:serverTimestamp()});$("reportDialog").close();$("reportDetails").value="";toast("تم استلام البلاغ. شكراً لمساعدتنا في الحفاظ على المجتمع.");}catch(err){$("reportError").textContent="تعذر إرسال البلاغ. تحقق من قواعد Firestore."}};
$("discoverableToggle").onchange=async()=>{if(!user){$("discoverableToggle").checked=false;openAuth();return}try{const p=await getDoc(doc(db,"wb_users",user.uid));if(!p.exists()||p.data().ageConfirmed!==true){$("discoverableToggle").checked=false;toast("أكمل إقرار العمر أولاً من بدء الدردشة.");return}await setDoc(doc(db,"public_profiles",user.uid),{uid:user.uid,name:user.displayName||"عضو Webook",bio:p.data().bio||"",ageConfirmed:true,discoverable:$("discoverableToggle").checked,status:"active",updatedAt:serverTimestamp()},{merge:true});toast($("discoverableToggle").checked?"أصبح ملفك ظاهراً في الاكتشاف.":"تم إخفاء ملفك من الاكتشاف.");}catch(e){toast("تعذر تحديث إعداد الخصوصية.")}};
let stopNoticeListener=null,noticePrimed=false;
$("notifications").onclick=async()=>{
 if(!user){openAuth();return}
 if(!("Notification"in window)){toast("هذا المتصفح لا يدعم إشعارات النظام.");return}
 try{
  const permission=await Notification.requestPermission();
  if(permission!=="granted"){toast("لم يتم السماح بالإشعارات من المتصفح.");return}
  toast("تم السماح بالإشعارات أثناء استخدام Webook.");
  startNoticeListener();
 }catch(e){toast("تعذر تفعيل الإشعارات في هذا المتصفح.");}
};
function startNoticeListener(){
 if(stopNoticeListener||!user||!("Notification"in window)||Notification.permission!=="granted")return;
 noticePrimed=false;
 stopNoticeListener=onSnapshot(query(collection(db,"conversations"),where("participants","array-contains",user.uid),limit(60)),snap=>{
  if(!noticePrimed){noticePrimed=true;return}
  snap.docChanges().forEach(change=>{
   const data=change.doc.data();
   if(data.lastSender&&data.lastSender!==user.uid&&data.lastMessage&&document.visibilityState==="hidden"){
    try{new Notification("رسالة جديدة على Webook",{body:String(data.lastMessage).slice(0,100),tag:"webook-"+change.doc.id})}catch(_){}
   }
  });
 },()=>{if(stopNoticeListener){stopNoticeListener();stopNoticeListener=null}});
}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&stopNoticeListener===null&&user)startNoticeListener()});
$("searchOpen").onclick=()=>{go("discover");$("peopleSearch").focus()};
$("addStory").onclick=()=>{if(!user){openAuth();return}$("storyError").textContent="";$("storyForm").reset();$("storyDialog").showModal()};
$("postMedia").onchange=()=>{$("postFileName").textContent=$("postMedia").files[0]?.name||""};
async function uploadCommunityFile(file,folder){if(!file) return "";if(!/^(image|video)\//.test(file.type))throw new Error("نوع الملف غير مدعوم.");const max=file.type.startsWith("video/")?25:8;if(file.size>max*1024*1024)throw new Error("حجم الملف أكبر من "+max+"MB.");const path=folder+"/"+user.uid+"/"+Date.now()+"-"+file.name.replace(/[^a-zA-Z0-9._-]/g,"_");const up=await uploadBytes(storageRef(storage,path),file,{contentType:file.type});return await getDownloadURL(up.ref)}
async function loadFeed(){const box=$("feedPosts");if(!box)return;if(!user){box.innerHTML='<div class="empty-state"><b>سجّل الدخول لمشاهدة المنشورات</b></div>';return}try{const snap=await getDocs(query(collection(db,"posts"),where("status","==","published"),limit(40)));const items=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));box.innerHTML=items.length?items.map(p=>'<article class="feed-post"><header><div class="person-avatar">'+(p.photoURL?'<img src="'+safe(p.photoURL)+'" alt="">':safe((p.name||"W").slice(0,1)))+'</div><div><b>'+safe(p.name||"عضو Webook")+'</b><small>منشور على Webook</small></div></header>'+(p.text?'<p>'+safe(p.text).replace(/\\n/g,"<br>")+'</p>':"")+(p.mediaURL?(p.mediaType?.startsWith("video/")?'<video controls playsinline src="'+safe(p.mediaURL)+'"></video>':'<img class="post-media" src="'+safe(p.mediaURL)+'" alt="صورة منشور">'):"")+'</article>').join(""):'<div class="empty-state"><b>لا توجد منشورات بعد</b><p>كن أول من يشارك شيئاً مع المجتمع.</p></div>'}catch(e){box.innerHTML='<div class="empty-state"><b>تعذر تحميل المنشورات</b><p>تحقق من نشر قواعد Firestore.</p></div>'}}
$("publishPost").onclick=async()=>{if(!user){openAuth();return}const text=$("postText").value.trim(),file=$("postMedia").files[0];if(!text&&!file){toast("اكتب شيئاً أو أرفق صورة.");return}const b=$("publishPost");b.disabled=true;try{const mediaURL=file?await uploadCommunityFile(file,"post-media"):"";await addDoc(collection(db,"posts"),{uid:user.uid,name:user.displayName||"عضو Webook",photoURL:user.photoURL||"",text,mediaURL,mediaType:file?.type||"",status:"published",createdAt:serverTimestamp()});$("postText").value="";$("postMedia").value="";$("postFileName").textContent="";toast("تم نشر منشورك.");loadFeed()}catch(e){toast("تعذر النشر: "+(e.message||"تحقق من قواعد Firestore وStorage."))}finally{b.disabled=false}};
$("storyForm").onsubmit=async e=>{e.preventDefault();if(!user)return;const f=$("storyMedia").files[0],b=$("storyForm").querySelector("button");b.disabled=true;try{const mediaURL=await uploadCommunityFile(f,"story-media");await addDoc(collection(db,"stories"),{uid:user.uid,name:user.displayName||"عضو Webook",photoURL:user.photoURL||"",mediaURL,mediaType:f.type,caption:$("storyCaption").value.trim(),createdAt:serverTimestamp(),expiresAt:new Date(Date.now()+24*60*60*1000)});$("storyDialog").close();toast("تم نشر قصتك لمدة 24 ساعة.");loadStories()}catch(e){$("storyError").textContent=e.message||"تعذر نشر القصة. تحقق من قواعد Storage وFirestore."}finally{b.disabled=false}};
async function loadStories(){if(!user)return;try{const snap=await getDocs(query(collection(db,"stories"),limit(60)));const stories=snap.docs.map(d=>({id:d.id,...d.data()})).filter(s=>s.expiresAt?.toDate?.()>new Date());const own='<button class="story add-story" id="addStory"><span class="story-ring"><span>＋</span></span><small>قصتك</small></button>'; $("stories").innerHTML=own+stories.map(s=>'<button class="story" data-story="'+safe(s.id)+'"><span class="story-ring"><span>'+(s.photoURL?'<img src="'+safe(s.photoURL)+'" alt="">':safe((s.name||"W").slice(0,1)))+'</span></span><small>'+safe(s.name||"عضو")+'</small></button>').join("");$("addStory").onclick=()=>{if(!user){openAuth();return}$("storyForm").reset();$("storyDialog").showModal()};$("stories").querySelectorAll("[data-story]").forEach(b=>b.onclick=()=>{const s=stories.find(x=>x.id===b.dataset.story);if(s)showStory(s)})}catch(e){console.warn("stories",e)}}
function showStory(s){const w=window.open("","_blank");if(!w){toast("اسمح بفتح نافذة القصة.");return}const media=s.mediaType?.startsWith("video/")?'<video controls autoplay playsinline src="'+safe(s.mediaURL)+'"></video>':'<img src="'+safe(s.mediaURL)+'">';w.document.write('<meta name="viewport" content="width=device-width,initial-scale=1"><title>قصة Webook</title><body style="margin:0;background:#02080d;color:white;font:16px sans-serif;display:grid;place-items:center;height:100vh"><main style="max-width:100%;text-align:center">'+media+'<p>'+safe(s.caption||"")+'</p></main></body>')}
loadStories();loadFeed();
$("privacySettings").onclick=()=>toast("يمكنك إخفاء ملفك من خيار الخصوصية في حسابك.");
$("blockedUsers").onclick=loadBlockedUsers;
async function blockUser(uid,name="هذا المستخدم"){
 if(!user||!uid||uid===user.uid)return;
 if(!confirm("حظر "+name+"؟ لن يظهر لك في الاكتشاف."))return;
 try{await setDoc(doc(db,"wb_users",user.uid,"blocked",uid),{uid,createdAt:serverTimestamp()});toast("تم حظر المستخدم.");if(document.querySelector("#view-discover.active"))loadPeople();if(document.querySelector("#view-messages.active"))loadConnections();}
 catch(e){toast("تعذر الحظر. تحقق من قواعد Firestore.");}
}
async function loadBlockedUsers(){
 if(!user){openAuth();return}
 const box=$("blockedList");box.innerHTML='<div class="loading-state">جارٍ تحميل قائمة الحظر…</div>';$("blockedDialog").showModal();
 try{
  const snap=await getDocs(collection(db,"wb_users",user.uid,"blocked"));
  if(!snap.size){box.innerHTML='<div class="empty-state">لا يوجد مستخدمون محظورون.</div>';return}
  const cards=await Promise.all(snap.docs.map(async d=>{let name="عضو Webook";try{const p=await getDoc(doc(db,"public_profiles",d.id));if(p.exists())name=p.data().name||name}catch(_){}return '<article class="person-card"><div class="person-avatar">'+safe(name.slice(0,1))+'</div><div class="person-info"><b>'+safe(name)+'</b><p>ضمن قائمة الحظر</p></div><button class="person-action" data-unblock="'+safe(d.id)+'">إلغاء الحظر</button></article>'}));
  box.innerHTML=cards.join("");box.querySelectorAll("[data-unblock]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await deleteDoc(doc(db,"wb_users",user.uid,"blocked",b.dataset.unblock));toast("تم إلغاء الحظر.");loadBlockedUsers();if(document.querySelector("#view-discover.active"))loadPeople()}catch(e){toast("تعذر إلغاء الحظر.");b.disabled=false}});
 }catch(e){box.innerHTML='<div class="empty-state">تعذر تحميل قائمة الحظر. تحقق من قواعد Firestore.</div>'}
}
$("reportCenter").onclick=()=>toast("للإبلاغ عن حساب، افتح صفحة اكتشف ثم اضغط ⋯ بجانب الحساب.");
if("serviceWorker"in navigator&&location.protocol.startsWith("http"))addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
