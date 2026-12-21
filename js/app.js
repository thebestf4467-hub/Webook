import {initializeApp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {getAuth,onAuthStateChanged,createUserWithEmailAndPassword,signInWithEmailAndPassword,updateProfile,signOut} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {getFirestore,doc,setDoc,getDoc,serverTimestamp} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
const config={apiKey:"AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",authDomain:"webook-c6485.firebaseapp.com",projectId:"webook-c6485",storageBucket:"webook-c6485.firebasestorage.app",messagingSenderId:"571719069521",appId:"1:571719069521:web:499ca4529192160223ad70"};
const app=initializeApp(config),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
let mode="text",authMode="login",user=null,ageAccepted=sessionStorage.getItem("wb_age_ok")==="1",toastTimer;
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("show"),3200)}
function go(view){document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+view));document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));window.scrollTo({top:0,behavior:"smooth"})}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>go(b.dataset.go)));
document.querySelectorAll("[data-mode]").forEach(b=>b.addEventListener("click",()=>{mode=b.dataset.mode;document.querySelectorAll(".mode").forEach(x=>x.classList.toggle("active",x.dataset.mode===mode))}));
function openAuth(which="login"){authMode=which;document.querySelectorAll("[data-auth]").forEach(b=>b.classList.toggle("active",b.dataset.auth===which));$("nameWrap").hidden=which!=="signup";$("displayName").required=which==="signup";$("authHeading").textContent=which==="signup"?"أنشئ حسابك في Webook":"أهلاً بك من جديد";$("authDescription").textContent=which==="signup"?"خطوة واحدة لتبدأ التواصل.":"سجّل الدخول لتكمل رحلتك."; $("authSubmit").textContent=which==="signup"?"إنشاء الحساب":"تسجيل الدخول";$("authError").textContent="";$("authDialog").showModal()}
$("loginOpen").onclick=()=>openAuth();$("profileAuth").onclick=()=>openAuth();$("profileOpen").onclick=()=>go("profile");
document.querySelectorAll("[data-auth]").forEach(b=>b.onclick=()=>openAuth(b.dataset.auth));
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$("startRandom").onclick=$("chatStart").onclick=()=>{go("chat");if(!user){openAuth("signup");toast("أنشئ حساباً أولاً لتتمكن من بدء اللقاءات.");return}if(!ageAccepted){$("ageDialog").showModal();return}toast("خدمة المطابقة تحتاج تفعيل قاعدة انتظار آمنة قبل استقبال المستخدمين.")};
$("ageContinue").onclick=()=>{if(!$("ageCheck").checked){toast("يرجى تأكيد أن عمرك 18 عاماً أو أكثر.");return}ageAccepted=true;sessionStorage.setItem("wb_age_ok","1");$("ageDialog").close();toast("تم تسجيل إقرارك العمري على هذا الجهاز.")};
$("filterToggle").onclick=()=>$("filterPanel").hidden=!$("filterPanel").hidden;
$("peopleSearch").addEventListener("input",()=>{if($("peopleSearch").value.trim())toast("سيظهر البحث عند تفعيل دليل الحسابات العامة.")});
$("completeProfile").onclick=()=>{if(!user){openAuth("signup");return}openProfileEditor()};
function openProfileEditor(){if(!user){openAuth();return}$("editName").value=user.displayName||"";$("editBio").value="";$("profileDialog").showModal()}
$("editProfile").onclick=openProfileEditor;
$("profileForm").onsubmit=async e=>{e.preventDefault();if(!user)return;const name=$("editName").value.trim();try{await updateProfile(user,{displayName:name});await setDoc(doc(db,"wb_users",user.uid),{name,bio:$("editBio").value.trim(),updatedAt:serverTimestamp()},{merge:true});$("profileDialog").close();toast("تم تحديث اسم العرض.");refreshUser(user)}catch(err){$("profileError").textContent=err.message}};
$("authForm").onsubmit=async e=>{e.preventDefault();$("authSubmit").disabled=true;$("authError").textContent="";try{const email=$("email").value.trim(),password=$("password").value; if(authMode==="signup"){const name=$("displayName").value.trim();if(name.length<2)throw new Error("اكتب اسماً من حرفين على الأقل.");const c=await createUserWithEmailAndPassword(auth,email,password);await updateProfile(c.user,{displayName:name});await setDoc(doc(db,"wb_users",c.user.uid),{uid:c.user.uid,name,email:c.user.email,bio:"",ageConfirmed:false,status:"active",createdAt:serverTimestamp()})}else{const c=await signInWithEmailAndPassword(auth,email,password);const ref=doc(db,"wb_users",c.user.uid);if(!(await getDoc(ref)).exists())await setDoc(ref,{uid:c.user.uid,name:c.user.displayName||"عضو Webook",email:c.user.email,bio:"",ageConfirmed:false,status:"active",createdAt:serverTimestamp()})}$("authDialog").close();toast("تم تسجيل الدخول بنجاح.");}catch(err){const m={"auth/email-already-in-use":"هذا البريد مسجل مسبقاً.","auth/invalid-credential":"البريد أو كلمة المرور غير صحيحة.","auth/weak-password":"كلمة المرور يجب أن تكون 8 أحرف على الأقل.","auth/network-request-failed":"تحقق من اتصال الإنترنت.","permission-denied":"تعذر حفظ ملفك. تحقق من نشر قواعد Firestore."};$("authError").textContent=m[err.code]||err.message||"حدث خطأ غير متوقع."}finally{$("authSubmit").disabled=false}};
function refreshUser(u){user=u;$("loginOpen").hidden=!!u;$("profileOpen").textContent=u?(u.displayName||"U").slice(0,1).toUpperCase():"W";$("profileAvatar").textContent=u?(u.displayName||"U").slice(0,1).toUpperCase():"W";$("profileName").textContent=u?.displayName||"عضو Webook";$("profileEmail").textContent=u?.email||"سجّل الدخول لإدارة ملفك";$("profileAuth").hidden=!!u;$("signOut").hidden=!u}
onAuthStateChanged(auth,u=>refreshUser(u));
$("signOut").onclick=async()=>{await signOut(auth);toast("تم تسجيل الخروج.")};
$("notifications").onclick=()=>toast("لا توجد إشعارات جديدة.");
$("searchOpen").onclick=()=>{go("discover");$("peopleSearch").focus()};
$("addStory").onclick=()=>toast(user?"نشر القصص سيتاح بعد ربط تخزين الوسائط.":"سجّل الدخول أولاً.");
$("privacySettings").onclick=()=>toast("إعدادات الخصوصية ستظهر مع تفعيل خدمات الحساب.");
$("blockedUsers").onclick=()=>toast("قائمة الحظر ستتاح بعد تفعيل نظام الأمان.");
$("reportCenter").onclick=()=>toast("مركز البلاغات قيد الإعداد.");
if("serviceWorker"in navigator&&location.protocol.startsWith("http"))addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
