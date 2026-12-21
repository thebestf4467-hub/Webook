import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, updateProfile, signOut } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDE4KSopK_w6A2_ex7-hP0GrAel5Qx_E7o",
  authDomain: "webook-c6485.firebaseapp.com",
  projectId: "webook-c6485",
  storageBucket: "webook-c6485.firebasestorage.app",
  messagingSenderId: "571719069521",
  appId: "1:571719069521:web:499ca4529192160223ad70"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);
const modeButtons = [...document.querySelectorAll(".mode-option")];
let selectedMode = "text", authMode = "login", toastTimer;

function notify(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3600);
}
function showAuthError(message) { $("authError").textContent = message; }
function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.auth === mode));
  $("nameField").hidden = mode !== "signup";
  $("displayName").required = mode === "signup";
  $("password").autocomplete = mode === "signup" ? "new-password" : "current-password";
  $("authSubmit").textContent = mode === "signup" ? "إنشاء حساب" : "دخول إلى حسابي";
  $("authTitle").textContent = mode === "signup" ? "ابدأ رحلتك في Webook" : "مرحباً بعودتك";
  $("authIntro").textContent = mode === "signup" ? "أنشئ حساباً لتتمكن من استخدام المنصة." : "سجّل الدخول للمتابعة إلى حسابك.";
  showAuthError("");
}
modeButtons.forEach(button => button.addEventListener("click", () => {
  selectedMode = button.dataset.mode;
  modeButtons.forEach(item => {
    const active = item === button;
    item.classList.toggle("active", active);
    item.setAttribute("aria-pressed", String(active));
  });
}));
$("startButton").addEventListener("click", () => {
  if (!auth.currentUser) {
    $("ageDialog").showModal();
    return;
  }
  $("ageDialog").showModal();
});
$("confirmAge").addEventListener("click", () => {
  $("ageDialog").close();
  if (!auth.currentUser) {
    setAuthMode("signup");
    $("loginDialog").showModal();
    notify("أنشئ حساباً أولاً حتى نتمكن من إدخالك إلى المطابقة.");
    return;
  }
  notify(selectedMode === "text" ? "تم تأكيد العمر. محرك المطابقة النصية هو المرحلة التالية." : "تم تأكيد العمر. ربط الفيديو هو المرحلة التالية.");
});
$("cancelAge").addEventListener("click", () => $("ageDialog").close());
$("loginButton").addEventListener("click", () => { setAuthMode("login"); $("loginDialog").showModal(); });
$("closeLogin").addEventListener("click", () => $("loginDialog").close());
$("languageButton").addEventListener("click", () => notify("ستتوفر الواجهة الإنجليزية في مرحلة تعدد اللغات."));
document.querySelectorAll(".auth-tab").forEach(b => b.addEventListener("click", () => setAuthMode(b.dataset.auth)));

$("authForm").addEventListener("submit", async event => {
  event.preventDefault();
  const email = $("email").value.trim();
  const password = $("password").value;
  const name = $("displayName").value.trim();
  $("authSubmit").disabled = true;
  $("authSubmit").textContent = "جارٍ الاتصال…";
  showAuthError("");
  try {
    if (authMode === "signup") {
      if (name.length < 2) throw new Error("اكتب اسماً يتكون من حرفين على الأقل.");
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: name });
      await setDoc(doc(db, "wb_users", credential.user.uid), {
        uid: credential.user.uid, name, email: credential.user.email,
        ageConfirmed: false, createdAt: serverTimestamp(), status: "active"
      });
      $("loginDialog").close();
      notify("تم إنشاء حسابك بنجاح.");
    } else {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      const profileRef = doc(db, "wb_users", credential.user.uid);
      const profile = await getDoc(profileRef);
      if (!profile.exists()) {
        await setDoc(profileRef, {
          uid: credential.user.uid, name: credential.user.displayName || "عضو Webook",
          email: credential.user.email, ageConfirmed: false,
          createdAt: serverTimestamp(), status: "active"
        });
      }
      $("loginDialog").close();
      notify("تم تسجيل الدخول بنجاح.");
    }
  } catch (error) {
    const messages = {
      "auth/email-already-in-use": "هذا البريد مسجل مسبقاً. جرّب تسجيل الدخول.",
      "auth/invalid-email": "صيغة البريد الإلكتروني غير صحيحة.",
      "auth/weak-password": "كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل.",
      "auth/invalid-credential": "البريد أو كلمة المرور غير صحيحة.",
      "auth/network-request-failed": "تعذر الاتصال. تحقق من الإنترنت وحاول مجدداً.",
      "permission-denied": "قواعد Firestore لا تسمح بحفظ الملف الشخصي بعد. نحتاج نشر القواعد الجديدة."
    };
    showAuthError(messages[error.code] || error.message || "حدث خطأ غير متوقع.");
  } finally {
    $("authSubmit").disabled = false;
    $("authSubmit").textContent = authMode === "signup" ? "إنشاء حساب" : "دخول إلى حسابي";
  }
});

$("signOutButton").addEventListener("click", async () => {
  await signOut(auth);
  $("loginDialog").close();
  notify("تم تسجيل الخروج.");
});
onAuthStateChanged(auth, user => {
  $("loginButton").hidden = !!user;
  $("profileChip").hidden = !user;
  $("signOutButton").hidden = !user;
  if (user) $("profileChip").textContent = user.displayName || "حسابي";
});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}