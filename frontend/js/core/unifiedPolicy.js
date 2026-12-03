// GOALisB Executive Split-Screen Auth Dashboard, Dynamic OTP Channel (SMS/WhatsApp), 7-Day Trial Countdown & Institutional Console
(function () {
  const TOKEN_KEY = "goalisb_cbse_token";
  const USER_KEY = "goalisb_cbse_user";
  let _otpChannelInfo = { phone_channel: "SMS", display_label: "Email + SMS", whatsapp_enabled: false, sms_enabled: true };

  fetch("/api/auth/otp-channels")
    .then(r => r.json())
    .then(d => {
      if (d && d.phone_channel) {
        _otpChannelInfo = d;
        const lbl = document.getElementById("gPhoneChannelLabel");
        const badge = document.getElementById("gOtpChannelBadge");
        if (lbl) lbl.textContent = `Mobile Number (${d.phone_channel} OTP)`;
        if (badge) badge.textContent = `Verified via ${d.display_label} OTP`;
      }
    })
    .catch(() => {});

  function getStoredUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || "null"); } catch { return null; }
  }
  function getToken() {
    return localStorage.getItem(TOKEN_KEY) || "";
  }
  function saveSession(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (typeof applyActiveStudentClass === "function" && user.student_class) {
      applyActiveStudentClass(user.student_class);
    }
    unlockAllChaptersForTrial(user);
    renderHeaderTrialCountdown(user);
    enforceDoubtSolverPolicy(user);
  }

  function unlockAllChaptersForTrial(user) {
    if (!user) return;
    if (window.store && window.store.permissions) {
      window.store.permissions.isChapterUnlocked = () => true;
      window.store.permissions.isSubjectUnlocked = () => true;
    }
    if (typeof subjectsRegistry !== "undefined") {
      Object.keys(subjectsRegistry).forEach((s) => {
        if (subjectsRegistry[s] && subjectsRegistry[s].chapters) {
          subjectsRegistry[s].freeChapters = Object.keys(subjectsRegistry[s].chapters);
        }
      });
    }
    if (window.tab1 && typeof window.tab1.renderSidebar === "function") {
      window.tab1.renderSidebar();
    }
  }

  let _countdownTimer = null;
  function renderHeaderTrialCountdown(user) {
    let badge = document.getElementById("goalisbTrialCountdownBadge");
    if (!badge) {
      const headerRight = document.querySelector("header .flex.items-center:last-child") || document.querySelector("header");
      if (!headerRight) return;
      badge = document.createElement("button");
      badge.id = "goalisbTrialCountdownBadge";
      badge.type = "button";
      badge.className = "px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-sm";
      badge.onclick = () => openUpgradeWall(false);
      headerRight.prepend(badge);
    }

    if (!user) {
      badge.classList.add("hidden");
      return;
    }
    badge.classList.remove("hidden");

    const tier = (user.plan_tier || "FREE").toUpperCase();
    if (tier !== "FREE") {
      badge.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-950/80 border border-emerald-600/50 text-emerald-300 flex items-center gap-1.5 cursor-pointer";
      badge.innerHTML = `<span>👑</span> <span>${tier === "INSTITUTIONAL" ? (user.institution_code || "Institutional") : "PRO Active"}</span>`;
      if (_countdownTimer) clearInterval(_countdownTimer);
      return;
    }

    function tick() {
      const expMs = user.trial_expires_at_iso ? Date.parse(user.trial_expires_at_iso) : (Date.now() + 7 * 86400000);
      const diff = expMs - Date.now();
      if (diff <= 0) {
        badge.className = "px-3 py-1.5 rounded-lg text-xs font-extrabold bg-rose-600 text-white animate-pulse flex items-center gap-1.5 cursor-pointer";
        badge.innerHTML = `<span>🔒</span> <span>Free Trial Expired • Upgrade to PRO</span>`;
        openUpgradeWall(true);
        return;
      }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const mockLeft = Math.max(0, 1 - Number(user.full_mocks_used || 0));
      badge.className = "px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-950/90 border border-amber-500/50 text-amber-200 hover:bg-amber-900/90 flex items-center gap-1.5 cursor-pointer";
      badge.innerHTML = `<span>⏳</span> <span>Free Trial: ${d}d ${h}h ${m}m ${s}s left • ${mockLeft}/1 Full Mock</span>`;
    }
    tick();
    if (_countdownTimer) clearInterval(_countdownTimer);
    _countdownTimer = setInterval(tick, 1000);
  }

  function enforceDoubtSolverPolicy(user) {
    if (!user) return;
    const isFree = (user.plan_tier || "FREE").toUpperCase() === "FREE";
    const ws5 = document.getElementById("workspace-5") || document.getElementById("tabContent_5");
    if (!ws5) return;

    const inputEl = ws5.querySelector("textarea, input[type='text']");
    const sendBtn = Array.from(ws5.querySelectorAll("button")).find(b => /ask|send|solve|submit/i.test(b.textContent));
    let banner = document.getElementById("freeDoubtPresetBanner");

    if (isFree) {
      if (inputEl) {
        inputEl.disabled = true;
        inputEl.placeholder = "Free Trial: Select from the curated Preset Queries below. Live Custom AI Doubt Solver unlocks in PRO.";
      }
      if (sendBtn) sendBtn.disabled = true;
      if (!banner) {
        banner = document.createElement("div");
        banner.id = "freeDoubtPresetBanner";
        banner.className = "p-3.5 mb-3 rounded-xl bg-amber-950/60 border border-amber-600/40 text-xs text-amber-200 flex items-center justify-between gap-3";
        banner.innerHTML = `
          <div><strong>7-Day Free Trial Doubt Solver:</strong> Use any pre-loaded Board Doubt Query below. Custom live AI prompting unlocks on the <strong>PRO Plan</strong>.</div>
          <button type="button" onclick="window.openGoalisbUpgrade(false)" class="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-extrabold whitespace-nowrap cursor-pointer">Unlock Live AI →</button>
        `;
        ws5.prepend(banner);
      }
    } else {
      if (inputEl) inputEl.disabled = false;
      if (sendBtn) sendBtn.disabled = false;
      if (banner) banner.remove();
    }
  }

  window.authorizeFullMockLaunch = async function (mockLabel) {
    const user = getStoredUser();
    if (!user) {
      openMandatoryAuthGate();
      return false;
    }
    const res = await fetch("/api/auth/full-mock/consume", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${getToken()}` },
      body: JSON.stringify({ mock_label: mockLabel || "Full Timed Mock" })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.detail || "Free Tier allows 1 Full Timed Mock (+ Linked Forecaster). Upgrade to PRO for unlimited Full Mocks.");
      openUpgradeWall(false);
      return false;
    }
    user.full_mocks_used = data.full_mocks_used;
    user.last_mock_serial_id = data.mock_serial_id;
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    renderHeaderTrialCountdown(user);
    return data.mock_serial_id;
  };

  // Executive Split-Screen Auth & Onboarding Dashboard
  function openMandatoryAuthGate(defaultTab = "signin") {
    document.querySelectorAll("#authModal, #authModalDialog, #goalisbMandatoryAuthGate").forEach(el => el.remove());

    const phoneCh = _otpChannelInfo.phone_channel || "SMS";
    const dispLabel = _otpChannelInfo.display_label || `Email + ${phoneCh}`;

    const gate = document.createElement("div");
    gate.id = "goalisbMandatoryAuthGate";
    gate.className = "fixed inset-0 z-[9999] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4 md:p-8 overflow-y-auto";
    gate.innerHTML = `
      <div class="w-full max-w-5xl bg-slate-900 rounded-3xl shadow-2xl border border-slate-800 overflow-hidden grid grid-cols-1 lg:grid-cols-12">

        <!-- LEFT EXECUTIVE VALUE & PLAN SHOWCASE PANEL -->
        <div class="lg:col-span-5 bg-gradient-to-br from-indigo-950 via-slate-900 to-slate-950 p-7 md:p-8 text-white flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800/80 space-y-6">
          <div class="space-y-4">
            <div class="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-indigo-500/15 border border-indigo-400/30 text-indigo-300 text-[11px] font-bold tracking-wide">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>GOALisB ACADEMIC ENGINE • 2026</span>
            </div>

            <div class="flex items-center gap-3.5 pt-1">
              <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 text-white font-black flex items-center justify-center text-xl shadow-lg shadow-indigo-600/30">√x</div>
              <div>
                <h1 class="text-xl font-black tracking-tight text-white">CBSE Master Console</h1>
                <p class="text-xs text-slate-400">Classes 10 • 11 • 12 Board &amp; Olympiad Suite</p>
              </div>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed pt-1">
              First-principles NCERT study guides, step-by-step Board rubric evaluation, and predictive score analytics built for individual learners and school cohorts.
            </p>
          </div>

          <!-- 3-Tier Access Summary Cards -->
          <div class="space-y-2.5">
            <div class="p-3.5 rounded-2xl bg-slate-900/90 border border-indigo-500/30 space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-indigo-300">⏳ 7-Day Free Trial (Individual)</span>
                <span id="gOtpChannelBadge" class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 font-mono text-[10px]">Verified via ${dispLabel} OTP</span>
              </div>
              <p class="text-[11px] text-slate-400 leading-snug">
                100% of NCERT chapters unlocked in your selected class + <strong class="text-slate-200">1 Full Timed Mock</strong> with Linked Score Forecaster + Preset Doubt Bank.
              </p>
            </div>

            <div class="p-3.5 rounded-2xl bg-slate-900/90 border border-emerald-500/30 space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-xs font-extrabold text-emerald-300">👑 PRO &amp; Institutional Cohorts</span>
                <span class="px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 font-mono text-[10px]">50 / 100 / 200 Batch</span>
              </div>
              <p class="text-[11px] text-slate-400 leading-snug">
                Unlimited Full Timed Mocks, Live Custom AI Doubt Solver, PYQ Vaults &amp; School Roster CSV Verification.
              </p>
            </div>
          </div>

          <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Single-Class &amp; School-Verified Access</span>
            <span class="font-mono text-indigo-400">v2.6 • Secure</span>
          </div>
        </div>

        <!-- RIGHT AUTH & ONBOARDING CONSOLE -->
        <div class="lg:col-span-7 bg-white text-slate-900 p-7 md:p-8 flex flex-col justify-center space-y-5">
          <div class="flex items-center justify-between">
            <div>
              <h2 id="gPanelHeading" class="text-lg font-black text-slate-900">Sign In to Your Workspace</h2>
              <p id="gPanelSub" class="text-xs text-slate-500">Enter your registered credentials or create a new 7-day trial account.</p>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold">
            <button type="button" id="gTabSignIn" class="py-2 rounded-lg bg-indigo-600 text-white shadow-sm cursor-pointer transition">Sign In</button>
            <button type="button" id="gTabSignUp" class="py-2 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition">Student Sign Up</button>
            <button type="button" id="gTabInst" class="py-2 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition">🏫 Institution</button>
          </div>

          <div id="gAuthAlert" class="hidden p-3 rounded-xl text-xs font-semibold border"></div>

          <!-- SIGN IN PANEL -->
          <form id="gFormSignIn" class="space-y-4 text-xs">
            <div>
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Registered Email Address</label>
              <input type="email" id="gInEmail" required placeholder="student@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600 transition">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Password</label>
              <input type="password" id="gInPass" required placeholder="••••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600 transition">
            </div>
            <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm shadow-md shadow-indigo-600/20 cursor-pointer transition">Sign In to Master Engine →</button>
            <p class="text-center text-[11px] text-slate-500 pt-1">
              New student? <button type="button" id="gQuickSwitchSignUp" class="text-indigo-600 font-bold hover:underline cursor-pointer">Start your 7-Day Free Trial</button>
            </p>
          </form>

          <!-- STUDENT SIGN UP PANEL -->
          <form id="gFormSignUp" class="hidden space-y-3 text-xs">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Student Full Name</label>
                <input type="text" id="gUpName" required placeholder="Rohan Kumar" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600">
              </div>
              <div>
                <label id="gPhoneChannelLabel" class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Mobile Number (${phoneCh} OTP)</label>
                <input type="tel" id="gUpPhone" required placeholder="+91 9876543210" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600">
              </div>
            </div>
            <div>
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Student Email (Verification OTP)</label>
              <input type="email" id="gUpEmail" required placeholder="student@example.com" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600">
            </div>
            <div class="grid grid-cols-3 gap-2.5">
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Enrolled Class</label>
                <select id="gUpClass" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold text-indigo-700">
                  <option value="10">Class 10</option>
                  <option value="11">Class 11</option>
                  <option value="12">Class 12</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Stream / Track</label>
                <select id="gUpTrack" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50">
                  <option value="Standard">Standard / PCM</option>
                  <option value="Science-PCB">Science (PCB)</option>
                  <option value="Commerce">Commerce</option>
                </select>
              </div>
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">School Code</label>
                <input type="text" id="gUpInst" value="DIRECT" placeholder="DIRECT or Code" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono uppercase">
              </div>
            </div>
            <div>
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Create Password (Min 6 Characters)</label>
              <input type="password" id="gUpPass" required minlength="6" placeholder="••••••••" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white outline-none focus:border-indigo-600">
            </div>
            <div id="gOtpVerifyBox" class="hidden p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-1.5">
              <label class="block text-[10px] font-extrabold uppercase text-emerald-800">Enter 6-Digit Verification OTP (${dispLabel})</label>
              <input type="text" id="gUpOtpCode" maxlength="6" placeholder="123456" class="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-white font-mono text-center text-base tracking-widest font-bold">
            </div>
            <button type="submit" id="gUpSubmitBtn" class="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-md shadow-emerald-600/20 cursor-pointer transition">Send ${phoneCh} / Email OTP &amp; Start Trial →</button>
          </form>

          <!-- INSTITUTION CLUSTER PANEL -->
          <div id="gFormInst" class="hidden space-y-3 text-xs">
            <div class="flex gap-2 p-1 rounded-xl bg-slate-100 text-[11px] font-bold">
              <button type="button" id="gInstSubLogin" class="flex-1 py-1.5 rounded-lg bg-slate-900 text-white cursor-pointer">School Admin Login &amp; CSV</button>
              <button type="button" id="gInstSubReg" class="flex-1 py-1.5 rounded-lg text-slate-600 cursor-pointer">Register New School Batch</button>
            </div>
            <form id="gInstLoginForm" class="space-y-3">
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Principal / Admin Email</label>
                <input type="email" id="gInstInEmail" required placeholder="principal@school.edu.in" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50">
              </div>
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Admin Password</label>
                <input type="password" id="gInstInPass" required placeholder="••••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50">
              </div>
              <button type="submit" class="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm cursor-pointer">Open Institutional Roster &amp; CSV Export →</button>
            </form>
            <form id="gInstRegForm" class="hidden space-y-2.5">
              <input type="text" id="gInstName" required placeholder="Institution Name (e.g., Delhi Public School, RKP)" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50">
              <div class="grid grid-cols-2 gap-2.5">
                <input type="text" id="gInstCode" required placeholder="School Code (e.g., DPS-RKP)" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono uppercase">
                <select id="gInstBatch" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-bold">
                  <option value="50">50 Students / Class</option>
                  <option value="100">100 Students / Class</option>
                  <option value="200">200 Students / Class</option>
                </select>
              </div>
              <input type="email" id="gInstEmail" required placeholder="Admin Official Email" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50">
              <input type="password" id="gInstPass" required placeholder="Create Admin Password" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50">
              <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm cursor-pointer">Activate Institutional Cluster →</button>
            </form>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(gate);

    const alertBox = document.getElementById("gAuthAlert");
    function showAlert(msg, isErr = true) {
      alertBox.className = `p-3 rounded-xl text-xs font-semibold border ${isErr ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"}`;
      alertBox.textContent = msg;
      alertBox.classList.remove("hidden");
    }

    const headings = {
      signin: ["Sign In to Your Workspace", "Enter your registered credentials or create a new 7-day trial account."],
      signup: ["Create Your 7-Day Free Trial Account", "Enroll in Class 10, 11, or 12 with full chapter access & 1 Full Timed Mock."],
      inst:   ["Institutional Cohort Portal", "Manage 50/100/200-seat school batches, verify subsidiary logins & export CSV rosters."]
    };

    const tabs = { signin: ["gTabSignIn", "gFormSignIn"], signup: ["gTabSignUp", "gFormSignUp"], inst: ["gTabInst", "gFormInst"] };
    function switchTab(t) {
      alertBox.classList.add("hidden");
      document.getElementById("gPanelHeading").textContent = headings[t][0];
      document.getElementById("gPanelSub").textContent = headings[t][1];
      Object.entries(tabs).forEach(([k, [btnId, panelId]]) => {
        const b = document.getElementById(btnId);
        const p = document.getElementById(panelId);
        if (k === t) {
          b.className = "py-2 rounded-lg bg-indigo-600 text-white shadow-sm cursor-pointer transition";
          p.classList.remove("hidden");
        } else {
          b.className = "py-2 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition";
          p.classList.add("hidden");
        }
      });
    }
    document.getElementById("gTabSignIn").onclick = () => switchTab("signin");
    document.getElementById("gTabSignUp").onclick = () => switchTab("signup");
    document.getElementById("gTabInst").onclick = () => switchTab("inst");
    document.getElementById("gQuickSwitchSignUp").onclick = () => switchTab("signup");
    switchTab(defaultTab);

    document.getElementById("gInstSubLogin").onclick = () => {
      document.getElementById("gInstSubLogin").className = "flex-1 py-1.5 rounded-lg bg-slate-900 text-white cursor-pointer";
      document.getElementById("gInstSubReg").className = "flex-1 py-1.5 rounded-lg text-slate-600 cursor-pointer";
      document.getElementById("gInstLoginForm").classList.remove("hidden");
      document.getElementById("gInstRegForm").classList.add("hidden");
    };
    document.getElementById("gInstSubReg").onclick = () => {
      document.getElementById("gInstSubReg").className = "flex-1 py-1.5 rounded-lg bg-slate-900 text-white cursor-pointer";
      document.getElementById("gInstSubLogin").className = "flex-1 py-1.5 rounded-lg text-slate-600 cursor-pointer";
      document.getElementById("gInstRegForm").classList.remove("hidden");
      document.getElementById("gInstLoginForm").classList.add("hidden");
    };

    document.getElementById("gFormSignIn").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const res = await fetch("/api/auth/student/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: document.getElementById("gInEmail").value,
            password: document.getElementById("gInPass").value
          })
        });
        const data = await res.json();
        if (!res.ok) return showAlert(data.detail || "Sign In failed.");
        saveSession(data.access_token, data.user);
        gate.remove();
      } catch (err) {
        showAlert("Network error: " + err.message);
      }
    };

    let pendingChallengeId = null;
    document.getElementById("gFormSignUp").onsubmit = async (e) => {
      e.preventDefault();
      const email = document.getElementById("gUpEmail").value;
      if (!pendingChallengeId) {
        const res = await fetch("/api/auth/student/register-otp/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: document.getElementById("gUpName").value,
            phone: document.getElementById("gUpPhone").value,
            email,
            student_class: parseInt(document.getElementById("gUpClass").value, 10),
            math_track: document.getElementById("gUpTrack").value,
            institution_code: document.getElementById("gUpInst").value || "DIRECT",
            password: document.getElementById("gUpPass").value
          })
        });
        const data = await res.json();
        if (!res.ok || data.ok === false) return showAlert(data.detail || "Registration failed.");
        pendingChallengeId = data.challenge_id;
        document.getElementById("gOtpVerifyBox").classList.remove("hidden");
        if (data.dev_otp) document.getElementById("gUpOtpCode").value = data.dev_otp;
        document.getElementById("gUpSubmitBtn").textContent = "Verify OTP & Enter Workspace →";
        showAlert(`OTP sent via ${data.channels} (Ref #${data.ref_id}).`, false);
      } else {
        const res = await fetch("/api/auth/student/register-otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challenge_id: pendingChallengeId,
            email,
            otp: document.getElementById("gUpOtpCode").value
          })
        });
        const data = await res.json();
        if (!res.ok) return showAlert(data.detail || "OTP verification failed.");
        saveSession(data.access_token, data.user);
        gate.remove();
      }
    };

    document.getElementById("gInstRegForm").onsubmit = async (e) => {
      e.preventDefault();
      const res = await fetch("/api/auth/institution/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          institution_name: document.getElementById("gInstName").value,
          institution_code: document.getElementById("gInstCode").value,
          batch_size_per_class: parseInt(document.getElementById("gInstBatch").value, 10),
          admin_email: document.getElementById("gInstEmail").value,
          admin_password: document.getElementById("gInstPass").value
        })
      });
      const data = await res.json();
      if (!res.ok) return showAlert(data.detail || "Institution registration failed.");
      openInstitutionDashboard(data.access_token);
    };

    document.getElementById("gInstLoginForm").onsubmit = async (e) => {
      e.preventDefault();
      const res = await fetch("/api/auth/institution/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          admin_email: document.getElementById("gInstInEmail").value,
          admin_password: document.getElementById("gInstInPass").value
        })
      });
      const data = await res.json();
      if (!res.ok) return showAlert(data.detail || "Institution login failed.");
      openInstitutionDashboard(data.access_token);
    };
  }

  async function openInstitutionDashboard(instToken) {
    const res = await fetch("/api/auth/institution/roster", {
      headers: { "Authorization": `Bearer ${instToken}` }
    });
    const data = await res.json();
    const gate = document.getElementById("goalisbMandatoryAuthGate");
    if (!gate) return;
    const cap = data.batch_size_per_class || 50;
    const c = data.class_counts || { 10: 0, 11: 0, 12: 0 };

    gate.innerHTML = `
      <div class="w-full max-w-4xl bg-white text-slate-900 rounded-3xl shadow-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
          <div>
            <h2 class="text-lg font-black">${data.institution_name} (${data.institution_code})</h2>
            <p class="text-xs text-slate-500">Batch Capacity: <strong>${cap} students/class</strong> • Class 10: ${c[10]}/${cap} | Class 11: ${c[11]}/${cap} | Class 12: ${c[12]}/${cap}</p>
          </div>
          <div class="flex gap-2">
            <a href="/api/auth/institution/export.csv?token=${encodeURIComponent(instToken)}" class="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">⬇ Download Tagged Students CSV</a>
            <button type="button" id="gInstSignOutBtn" class="px-3 py-2 rounded-xl bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer">Sign Out</button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-xs border-collapse">
            <thead>
              <tr class="bg-slate-100 border-b text-[11px] uppercase text-slate-600">
                <th class="p-2.5">Student</th><th class="p-2.5">Class</th><th class="p-2.5">Logins &amp; Active Mins</th><th class="p-2.5">Last Login (IST)</th><th class="p-2.5">Institute Tag</th><th class="p-2.5">Action</th>
              </tr>
            </thead>
            <tbody>
              ${(data.students || []).map(s => `
                <tr class="border-b">
                  <td class="p-2.5 font-bold">${s.full_name}<br><span class="font-normal text-slate-500">${s.email}</span></td>
                  <td class="p-2.5 font-bold text-indigo-700">Class ${s.student_class}</td>
                  <td class="p-2.5">${s.login_count} logins • ${Math.round((s.total_active_seconds || 0)/60)}m</td>
                  <td class="p-2.5 text-slate-500">${s.last_login_at || "-"}</td>
                  <td class="p-2.5"><span class="px-2 py-0.5 rounded font-bold ${s.institute_verified === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${s.institute_verified}</span></td>
                  <td class="p-2.5 space-x-1">
                    <button type="button" onclick="window._verifyInstStudent('${s.user_id}','VERIFIED','${instToken}')" class="px-2 py-1 rounded bg-emerald-600 text-white font-bold cursor-pointer">Verify</button>
                    <button type="button" onclick="window._verifyInstStudent('${s.user_id}','REJECTED','${instToken}')" class="px-2 py-1 rounded bg-rose-600 text-white font-bold cursor-pointer">Revoke</button>
                  </td>
                </tr>
              `).join("") || '<tr><td colspan="6" class="p-4 text-center text-slate-500">No students enrolled under this school code yet.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById("gInstSignOutBtn").onclick = () => openMandatoryAuthGate("inst");
  }

  window._verifyInstStudent = async function (userId, status, instToken) {
    await fetch("/api/auth/institution/verify-student", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${instToken}` },
      body: JSON.stringify({ user_id: userId, status })
    });
    openInstitutionDashboard(instToken);
  };

  function openUpgradeWall(mandatory = false) {
    document.getElementById("goalisbUpgradeWall")?.remove();
    const wall = document.createElement("div");
    wall.id = "goalisbUpgradeWall";
    wall.className = "fixed inset-0 z-[9998] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4";
    wall.innerHTML = `
      <div class="w-full max-w-md bg-white text-slate-900 rounded-2xl shadow-2xl p-6 space-y-4">
        <div class="flex items-center justify-between">
          <h3 class="text-lg font-black">${mandatory ? "7-Day Free Trial Ended" : "Upgrade to GOALisB PRO"}</h3>
          ${mandatory ? "" : '<button type="button" onclick="document.getElementById(\'goalisbUpgradeWall\').remove()" class="text-slate-400 hover:text-slate-700 font-bold cursor-pointer">✕</button>'}
        </div>
        <p class="text-xs text-slate-600">Unlock unlimited Full Timed Mocks, Live Custom AI Doubt Solver, Linked Score Forecaster &amp; full-year access.</p>
        <div class="space-y-2">
          <label class="block text-[10px] font-extrabold uppercase text-slate-500">Enter PRO Voucher / School Code</label>
          <div class="flex gap-2">
            <input type="text" id="gUpgradeVoucherInput" placeholder="GOALPRO or PRO30" class="flex-1 px-3 py-2 rounded-xl border border-slate-300 font-mono uppercase text-xs">
            <button type="button" id="gUpgradeVoucherBtn" class="px-4 py-2 rounded-xl bg-indigo-600 text-white font-extrabold text-xs cursor-pointer">Activate PRO</button>
          </div>
        </div>
        <div class="pt-2 border-t flex justify-between items-center text-xs">
          <span class="text-slate-500">Need to register a new account?</span>
          <button type="button" id="gUpgradeLogoutBtn" class="text-rose-600 font-bold cursor-pointer">Logout / New Sign Up</button>
        </div>
      </div>
    `;
    document.body.appendChild(wall);
    document.getElementById("gUpgradeLogoutBtn").onclick = () => {
      wall.remove();
      window.goalisbLogout();
    };
    document.getElementById("gUpgradeVoucherBtn").onclick = () => {
      const code = (document.getElementById("gUpgradeVoucherInput").value || "").trim().toUpperCase();
      if (!["GOALPRO", "PRO30", "SCHOOLVIP", "DPS2026"].includes(code)) {
        alert("Enter a valid PRO voucher code (e.g., GOALPRO or PRO30).");
        return;
      }
      const u = getStoredUser();
      if (u) {
        u.plan_tier = "PRO";
        u.plan = "PRO";
        u.trial_expired = false;
        localStorage.setItem(USER_KEY, JSON.stringify(u));
        renderHeaderTrialCountdown(u);
        enforceDoubtSolverPolicy(u);
      }
      wall.remove();
    };
  }
  window.openGoalisbUpgrade = openUpgradeWall;

  window.goalisbLogout = function () {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    if (_countdownTimer) clearInterval(_countdownTimer);
    document.getElementById("goalisbTrialCountdownBadge")?.classList.add("hidden");
    openMandatoryAuthGate("signin");
  };

  setInterval(() => {
    const tk = getToken();
    if (!tk || document.hidden) return;
    fetch("/api/auth/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${tk}` },
      body: JSON.stringify({ seconds: 60 })
    }).catch(() => {});
  }, 60000);

  document.addEventListener("DOMContentLoaded", () => {
    const user = getStoredUser();
    const token = getToken();
    if (!user || !token) {
      openMandatoryAuthGate("signin");
    } else {
      unlockAllChaptersForTrial(user);
      renderHeaderTrialCountdown(user);
      enforceDoubtSolverPolicy(user);
      if (user.trial_expired && (user.plan_tier || "FREE").toUpperCase() === "FREE") {
        openUpgradeWall(true);
      }
    }
  });
})();
