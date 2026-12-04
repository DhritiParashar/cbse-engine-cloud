fetch("/api/health").catch(() => {});
// GOALisB International Full-Frame Auth & Onboarding Console (v3.0)
(function () {
  const TOKEN_KEY = "goalisb_cbse_token";
  const USER_KEY = "goalisb_cbse_user";

  // Portal-specific configuration (reusable across all 7 GOALisB engines)
  const PORTAL_CONFIG = {
    code: "CBSE",
    badge: "GOALisB GLOBAL ACADEMIC SUITE • 2026",
    title: "CBSE Master Intelligence Engine",
    subtitle: "Classes 10 • 11 • 12 Board & Olympiad Preparation Platform",
    tagline: "First-principles NCERT conceptual architecture, Board examiner rubric grading, and predictive rank analytics engineered for individual scholars and global partner schools.",
    metrics: [
      { value: "42+", label: "NCERT & Olympiad Modules" },
      { value: "6-Pillar", label: "Deep-Dive Study Architecture" },
      { value: "100%", label: "Rubric-Aligned Evaluation" }
    ],
    pillars: [
      { icon: "📘", title: "7-Day Full-Access Trial", desc: "Explore 100% of chapters across your enrolled class + 1 Full Timed Mock & Linked Score Forecaster." },
      { icon: "🧠", title: "Step-by-Step Rubric & AI Diagnostics", desc: "Pinpoint exact conceptual loss patterns with board-standard marking schemes and curated doubt banks." },
      { icon: "🏛️", title: "Institutional Cohort Governance", desc: "Dedicated 50, 100, or 200-seat batch clusters per class with live login telemetry & CSV verification." }
    ]
  };

  let _otpChannelInfo = { phone_channel: "Email", display_label: "Email", whatsapp_enabled: false, sms_enabled: false };

  function syncOtpChannelLabels(info) {
    _otpChannelInfo = info || _otpChannelInfo;
    const ch = _otpChannelInfo.phone_channel || "Email";
    const hasMobileOtp = (ch === "WhatsApp" || ch === "SMS");

    const phoneLbl = document.getElementById("gPhoneChannelLabel");
    const badge = document.getElementById("gOtpChannelBadge");
    const submitBtn = document.getElementById("gUpSubmitBtn");
    const otpBoxLbl = document.getElementById("gOtpVerifyLabel");

    if (phoneLbl) {
      phoneLbl.textContent = hasMobileOtp ? `Mobile Number (${ch} OTP)` : "Mobile Number (Account Recovery)";
    }
    if (badge) {
      badge.textContent = hasMobileOtp ? `Dual OTP: Email + ${ch}` : "Verified via Email OTP";
    }
    if (submitBtn && !submitBtn.dataset.otpSent) {
      submitBtn.textContent = hasMobileOtp ? `Send Email & ${ch} OTP →` : "Send Verification Email OTP →";
    }
    if (otpBoxLbl) {
      otpBoxLbl.textContent = hasMobileOtp ? `Enter 6-Digit Code Sent via Email & ${ch}` : "Enter 6-Digit Code Sent to Your Email";
    }
  }

  fetch("/api/auth/otp-channels")
    .then(r => r.json())
    .then(d => syncOtpChannelLabels(d))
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
    const headerRow = badge.parentElement;
    if (headerRow) { headerRow.classList.add("flex-nowrap", "whitespace-nowrap", "gap-1.5"); }
    document.querySelectorAll("header select").forEach(sel => { if ((sel.textContent || "").includes("Pro Learner") || (sel.textContent || "").includes("Free")) sel.closest("div")?.classList.add("hidden"); });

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

  // FULL-FRAME INTERNATIONAL EDTECH PORTAL LANDING & AUTH CONSOLE
  function openMandatoryAuthGate(defaultTab = "signin") {
    document.querySelectorAll("#authModal, #authModalDialog, #goalisbMandatoryAuthGate").forEach(el => el.remove());

    const ch = _otpChannelInfo.phone_channel || "Email";
    const hasMobileOtp = (ch === "WhatsApp" || ch === "SMS");

    const gate = document.createElement("div");
    gate.id = "goalisbMandatoryAuthGate";
    gate.className = "fixed inset-0 z-[9999] w-screen h-screen bg-slate-950 text-slate-100 overflow-y-auto flex flex-col";
    gate.innerHTML = `
      <!-- TOP GLOBAL PLATFORM HEADER -->
      <header class="w-full border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md px-6 lg:px-12 py-3.5 flex items-center justify-between shrink-0">
        <div class="flex items-center gap-3">
          <div class="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 text-white font-black flex items-center justify-center text-base shadow-lg shadow-indigo-600/30">√x</div>
          <div class="flex items-baseline gap-2.5">
            <span class="text-base font-black tracking-tight text-white">GOALisB</span>
            <span class="hidden sm:inline-block text-xs font-semibold text-slate-400">International Academic Intelligence Suite</span>
          </div>
        </div>
        <div class="flex items-center gap-3 text-xs">
          <span id="gOtpChannelBadge" class="px-3 py-1 rounded-full bg-indigo-950/90 border border-indigo-500/30 text-indigo-300 font-semibold">
            ${hasMobileOtp ? `Dual OTP: Email + ${ch}` : "Verified via Email OTP"}
          </span>
          <span class="hidden md:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-950/70 border border-emerald-500/30 text-emerald-300 font-semibold">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span> All Systems Operational
          </span>
        </div>
      </header>

      <!-- FULL-FRAME SPLIT WORKSPACE -->
      <main class="flex-1 w-full grid grid-cols-1 lg:grid-cols-12">

        <!-- LEFT EXECUTIVE SHOWCASE CANVAS (7 Columns) -->
        <section class="lg:col-span-7 relative bg-gradient-to-br from-slate-950 via-indigo-950/45 to-slate-950 px-6 sm:px-12 lg:px-16 py-10 lg:py-12 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800/80 overflow-hidden">
          <!-- Subtle Decorative Radial Glow -->
          <div class="pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-indigo-600/15 blur-3xl"></div>
          <div class="pointer-events-none absolute bottom-0 right-0 w-96 h-96 rounded-full bg-violet-600/10 blur-3xl"></div>

          <div class="relative z-10 max-w-2xl space-y-6">
            <div class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-indigo-500/10 border border-indigo-400/25 text-indigo-300 text-[11px] font-bold tracking-wider uppercase">
              <span>${PORTAL_CONFIG.badge}</span>
            </div>

            <div class="space-y-3">
              <h1 class="text-3xl sm:text-4xl xl:text-[42px] font-black tracking-tight text-white leading-[1.12]">
                ${PORTAL_CONFIG.title}
              </h1>
              <p class="text-sm sm:text-base font-semibold text-indigo-300">
                ${PORTAL_CONFIG.subtitle}
              </p>
              <p class="text-xs sm:text-sm text-slate-300/90 leading-relaxed max-w-xl">
                ${PORTAL_CONFIG.tagline}
              </p>
            </div>

            <!-- KEY METRIC STRIP -->
            <div class="grid grid-cols-3 gap-3 sm:gap-4 pt-1">
              ${PORTAL_CONFIG.metrics.map(m => `
                <div class="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800/90 backdrop-blur-sm">
                  <div class="text-lg sm:text-2xl font-black text-white tracking-tight">${m.value}</div>
                  <div class="text-[11px] text-slate-400 font-medium mt-0.5">${m.label}</div>
                </div>
              `).join("")}
            </div>

            <!-- 3 ARCHITECTURAL PILLARS -->
            <div class="space-y-3 pt-2">
              ${PORTAL_CONFIG.pillars.map(p => `
                <div class="flex items-start gap-3.5 p-3.5 rounded-2xl bg-slate-900/55 border border-slate-800/70 hover:border-indigo-500/30 transition">
                  <div class="w-9 h-9 rounded-xl bg-indigo-950/90 border border-indigo-500/30 flex items-center justify-center text-base shrink-0 mt-0.5">${p.icon}</div>
                  <div>
                    <h3 class="text-xs sm:text-sm font-extrabold text-white">${p.title}</h3>
                    <p class="text-[11px] sm:text-xs text-slate-400 leading-relaxed mt-0.5">${p.desc}</p>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>

          <!-- BOTTOM TRUST & COMPLIANCE BAR -->
          <div class="relative z-10 pt-8 mt-8 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-[11px] text-slate-400">
            <div class="flex items-center gap-4">
              <span>🔒 256-Bit JWT &amp; OTP Session Security</span>
              <span>•</span>
              <span>📊 Real-Time Institutional Audit Telemetry</span>
            </div>
            <span class="font-mono text-slate-500">GOALisB Global EdTech Infrastructure</span>
          </div>
        </section>

        <!-- RIGHT DEDICATED AUTH & ONBOARDING CONSOLE (5 Columns) -->
        <section class="lg:col-span-5 bg-white text-slate-900 px-6 sm:px-10 lg:px-12 py-8 lg:py-10 flex flex-col justify-center">
          <div class="w-full max-w-md mx-auto space-y-5">
            <div>
              <span class="text-[10px] font-extrabold uppercase tracking-widest text-indigo-600">Portal Access Console</span>
              <h2 id="gPanelHeading" class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mt-0.5">Sign In to Your Workspace</h2>
              <p id="gPanelSub" class="text-xs text-slate-500 mt-1">Access your enrolled class modules, mocks, and score analytics.</p>
            </div>

            <!-- NAVIGATION TABS -->
            <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/90 text-xs font-bold">
              <button type="button" id="gTabSignIn" class="py-2.5 rounded-lg bg-indigo-600 text-white shadow-sm cursor-pointer transition">Sign In</button>
              <button type="button" id="gTabSignUp" class="py-2.5 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition">Student Sign Up</button>
              <button type="button" id="gTabInst" class="py-2.5 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition">🏫 Institution</button>
            </div>

            <div id="gAuthAlert" class="hidden p-3.5 rounded-xl text-xs font-semibold border"></div>

            <!-- 1. SIGN IN FORM -->
            <form id="gFormSignIn" class="space-y-4 text-xs">
              <div class="grid grid-cols-3 gap-2.5">
            <div class="col-span-2">
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">Registered Email Address</label>
              <input type="email" id="gInEmail" required placeholder="name@institution.edu" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 transition">
            </div>
            <div>
              <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">Enrolled Class</label>
              <select id="gInClass" class="w-full px-2.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 font-bold text-indigo-700 outline-none focus:border-indigo-600">
                <option value="10">Class 10</option>
                <option value="11">Class 11</option>
                <option value="12" selected>Class 12</option>
              </select>
            </div>
          </div>
              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5">Password</label>
                <input type="password" id="gInPass" required placeholder="••••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 transition">
              </div>
              <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm shadow-lg shadow-indigo-600/20 cursor-pointer transition">Sign In to Workspace →</button>
              <div class="pt-2 text-center text-xs text-slate-500">
                New learner? <button type="button" id="gQuickSwitchSignUp" class="text-indigo-600 font-extrabold hover:underline cursor-pointer">Activate your 7-Day Free Trial →</button>
              </div>
            </form>

            <!-- 2. STUDENT SIGN UP FORM -->
            <form id="gFormSignUp" class="hidden space-y-3 text-xs">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Student Full Name</label>
                  <input type="text" id="gUpName" required placeholder="Rohan Kumar" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600">
                </div>
                <div>
                  <label id="gPhoneChannelLabel" class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    ${hasMobileOtp ? `Mobile Number (${ch} OTP)` : "Mobile Number (Account Recovery)"}
                  </label>
                  <div class="flex rounded-xl border border-slate-300 bg-slate-50/70 overflow-hidden focus-within:border-indigo-600 focus-within:bg-white">
                    <select id="gUpCountryCode" class="px-2 py-2 bg-slate-100 border-r border-slate-300 text-[11px] font-bold text-slate-700 outline-none">
                      <option value="+91">+91 IN</option>
                      <option value="+1">+1 US</option>
                      <option value="+44">+44 UK</option>
                      <option value="+971">+971 AE</option>
                      <option value="+65">+65 SG</option>
                      <option value="+61">+61 AU</option>
                    </select>
                    <input type="tel" id="gUpPhone" required placeholder="9876543210" class="w-full px-2.5 py-2 bg-transparent outline-none">
                  </div>
                </div>
              </div>

              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Student Email (Verification OTP)</label>
                <input type="email" id="gUpEmail" required placeholder="student@example.com" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600">
              </div>

              <div class="grid grid-cols-3 gap-2">
                <div>
                  <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Single Class</label>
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
                  <input type="text" id="gUpInst" value="DIRECT" placeholder="DIRECT" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50 font-mono uppercase">
                </div>
              </div>

              <div>
                <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Create Password (Min 6 Characters)</label>
                <input type="password" id="gUpPass" required minlength="6" placeholder="••••••••" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600">
              </div>

              <div id="gOtpVerifyBox" class="hidden p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-1.5">
                <label id="gOtpVerifyLabel" class="block text-[10px] font-extrabold uppercase text-emerald-800">
                  ${hasMobileOtp ? `Enter 6-Digit Code Sent via Email & ${ch}` : "Enter 6-Digit Code Sent to Your Email"}
                </label>
                <input type="text" id="gUpOtpCode" maxlength="6" placeholder="123456" class="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-white font-mono text-center text-base tracking-widest font-bold">
              </div>

              <button type="submit" id="gUpSubmitBtn" class="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm shadow-lg shadow-emerald-600/20 cursor-pointer transition">
                ${hasMobileOtp ? `Send Email & ${ch} OTP →` : "Send Verification Email OTP →"}
              </button>
            </form>

            <!-- 3. INSTITUTION COHORT FORM -->
            <div id="gFormInst" class="hidden space-y-3 text-xs">
              <div class="flex gap-1.5 p-1 rounded-xl bg-slate-100 text-[11px] font-bold">
                <button type="button" id="gInstSubLogin" class="flex-1 py-2 rounded-lg bg-slate-900 text-white cursor-pointer">Admin Roster &amp; CSV</button>
                <button type="button" id="gInstSubReg" class="flex-1 py-2 rounded-lg text-slate-600 cursor-pointer">Register School Batch</button>
              </div>
              <form id="gInstLoginForm" class="space-y-3">
                <div>
                  <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Principal / Coordinator Email</label>
                  <input type="email" id="gInstInEmail" required placeholder="principal@school.edu.in" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70">
                </div>
                <div>
                  <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Admin Password</label>
                  <input type="password" id="gInstInPass" required placeholder="••••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70">
                </div>
                <button type="submit" class="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm cursor-pointer">Open Verification Roster &amp; CSV →</button>
              </form>
              <form id="gInstRegForm" class="hidden space-y-2.5">
                <input type="text" id="gInstName" required placeholder="Institution Name (e.g., Delhi Public School, RKP)" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70">
                <div class="grid grid-cols-2 gap-2.5">
                  <input type="text" id="gInstCode" required placeholder="School Code (e.g., DPS-RKP)" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70 font-mono uppercase">
                  <select id="gInstBatch" class="w-full px-2.5 py-2 rounded-xl border border-slate-300 bg-slate-50/70 font-bold">
                    <option value="50">50 Students / Class</option>
                    <option value="100">100 Students / Class</option>
                    <option value="200">200 Students / Class</option>
                  </select>
                </div>
                <input type="email" id="gInstEmail" required placeholder="Admin Official Email" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70">
                <input type="password" id="gInstPass" required placeholder="Create Admin Password" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-slate-50/70">
                <button type="submit" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm cursor-pointer">Activate Institutional Cluster →</button>
              </form>
            </div>
          </div>
        </section>
      </main>
    `;
    document.body.appendChild(gate);
    syncOtpChannelLabels(_otpChannelInfo);

    const alertBox = document.getElementById("gAuthAlert");
    function showAlert(msg, isErr = true) {
      alertBox.className = `p-3.5 rounded-xl text-xs font-semibold border ${isErr ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"}`;
      alertBox.textContent = msg;
      alertBox.classList.remove("hidden");
    }

    const headings = {
      signin: ["Sign In to Your Workspace", "Access your enrolled class modules, mocks, and score analytics."],
      signup: ["Start Your 7-Day Free Trial", "Enroll in Class 10, 11, or 12 with 100% chapter access & 1 Full Timed Mock."],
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
          b.className = "py-2.5 rounded-lg bg-indigo-600 text-white shadow-sm cursor-pointer transition";
          p.classList.remove("hidden");
        } else {
          b.className = "py-2.5 rounded-lg text-slate-600 hover:text-slate-900 cursor-pointer transition";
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
      document.getElementById("gInstSubLogin").className = "flex-1 py-2 rounded-lg bg-slate-900 text-white cursor-pointer";
      document.getElementById("gInstSubReg").className = "flex-1 py-2 rounded-lg text-slate-600 cursor-pointer";
      document.getElementById("gInstLoginForm").classList.remove("hidden");
      document.getElementById("gInstRegForm").classList.add("hidden");
    };
    document.getElementById("gInstSubReg").onclick = () => {
      document.getElementById("gInstSubReg").className = "flex-1 py-2 rounded-lg bg-slate-900 text-white cursor-pointer";
      document.getElementById("gInstSubLogin").className = "flex-1 py-2 rounded-lg text-slate-600 cursor-pointer";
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
            student_class: parseInt(document.getElementById("gInClass")?.value || "12", 10),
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
      const dial = document.getElementById("gUpCountryCode")?.value || "+91";
      const rawPhone = document.getElementById("gUpPhone").value.trim();
      const fullPhone = rawPhone.startsWith("+") ? rawPhone : `${dial}${rawPhone}`;

      if (!pendingChallengeId) {
        const res = await fetch("/api/auth/student/register-otp/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            full_name: document.getElementById("gUpName").value,
            phone: fullPhone,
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
        const btn = document.getElementById("gUpSubmitBtn");
        btn.dataset.otpSent = "1";
        btn.textContent = "Verify 6-Digit OTP & Enter Workspace →";
        showAlert(`Verification OTP sent via ${data.channels} (Ref #${data.ref_id}). Valid for 10 minutes.`, false);
        if (window.startTimedOtpCountdown) window.startTimedOtpCountdown("gUp", pendingChallengeId, "Account Registration", "gUpOtpCode", showAlert);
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
      <div class="w-full min-h-screen bg-slate-950 p-6 lg:p-10 flex items-start justify-center">
        <div class="w-full max-w-5xl bg-white text-slate-900 rounded-3xl shadow-2xl p-6 sm:p-8 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
            <div>
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-indigo-600">Institutional Cohort Governance</span>
              <h2 class="text-xl font-black">${data.institution_name} (${data.institution_code})</h2>
              <p class="text-xs text-slate-500 mt-0.5">Batch Capacity: <strong>${cap} students/class</strong> • Class 10: ${c[10]}/${cap} | Class 11: ${c[11]}/${cap} | Class 12: ${c[12]}/${cap}</p>
            </div>
            <div class="flex gap-2">
              <a href="/api/auth/institution/export.csv?token=${encodeURIComponent(instToken)}" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">⬇ Download Tagged Students CSV</a>
              <button type="button" id="gInstSignOutBtn" class="px-3.5 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold cursor-pointer">Sign Out</button>
            </div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-slate-100 border-b text-[11px] uppercase text-slate-600">
                  <th class="p-3">Student</th><th class="p-3">Class</th><th class="p-3">Logins &amp; Active Mins</th><th class="p-3">Last Login (IST)</th><th class="p-3">Institute Tag</th><th class="p-3">Verification</th>
                </tr>
              </thead>
              <tbody>
                ${(data.students || []).map(s => `
                  <tr class="border-b hover:bg-slate-50">
                    <td class="p-3 font-bold">${s.full_name}<br><span class="font-normal text-slate-500">${s.email}</span></td>
                    <td class="p-3 font-bold text-indigo-700">Class ${s.student_class}</td>
                    <td class="p-3">${s.login_count} logins • ${Math.round((s.total_active_seconds || 0)/60)}m</td>
                    <td class="p-3 text-slate-500">${s.last_login_at || "-"}</td>
                    <td class="p-3"><span class="px-2.5 py-0.5 rounded-full font-bold ${s.institute_verified === 'VERIFIED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${s.institute_verified}</span></td>
                    <td class="p-3 space-x-1.5">
                      <button type="button" onclick="window._verifyInstStudent('${s.user_id}','VERIFIED','${instToken}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer">Verify</button>
                      <button type="button" onclick="window._verifyInstStudent('${s.user_id}','REJECTED','${instToken}')" class="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer">Revoke</button>
                    </td>
                  </tr>
                `).join("") || '<tr><td colspan="6" class="p-6 text-center text-slate-500">No students enrolled under this school code yet.</td></tr>'}
              </tbody>
            </table>
          </div>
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

  function bootUnifiedAuthGuard() {
    // Purge legacy guest/stale keys from older auth.js so Guest Mode never bypasses the Full-Frame Gate
    localStorage.removeItem("cbse_token");
    localStorage.removeItem("cbse_user");
    localStorage.removeItem("goalisb_guest_mode");

    const user = getStoredUser();
    const token = getToken();
    if (!user || !token) {
      if (!document.getElementById("goalisbMandatoryAuthGate")) {
        openMandatoryAuthGate("signin");
      }
    } else {
      unlockAllChaptersForTrial(user);
      renderHeaderTrialCountdown(user);
      enforceDoubtSolverPolicy(user);
      // Sync header identity label so it never says "Guest Mode"
      document.querySelectorAll("header span, header div").forEach(el => {
        if (el.childNodes.length === 1 && el.textContent.trim() === "Guest Mode") {
          el.textContent = user.full_name || user.email || "Student";
                  if (user.student_class && window.goalisbApplyEnrolledClass) window.goalisbApplyEnrolledClass(user.student_class);
        }
      });
      if (user.trial_expired && (user.plan_tier || "FREE").toUpperCase() === "FREE") {
        openUpgradeWall(true);
      }
    }
  }

  // Intercept any legacy "Sign In" or "Exit" header button click to launch the Full-Frame Auth Gate
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn) return;
    const txt = (btn.textContent || "").trim();
    if (!btn.closest("#goalisbMandatoryAuthGate") && (txt.includes("Exit") || txt.includes("Logout"))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.goalisbLogout();
    }
  }, true);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootUnifiedAuthGuard);
  } else {
    bootUnifiedAuthGuard();
  }
  setInterval(bootUnifiedAuthGuard, 1000);
})();

// --- TIMED RESEND OTP (45s Cooldown + 10m Validity) & FORGOT PASSWORD CONTROLLER ---
(function () {
  let _otpIntervals = {};

  window.startTimedOtpCountdown = function (prefix, challengeId, purpose, targetInputId, alertFn) {
    if (_otpIntervals[prefix]) clearInterval(_otpIntervals[prefix]);
    let cooldown = 45;
    let validity = 600;

    const timerEl = document.getElementById(`${prefix}TimerText`);
    const resendBtn = document.getElementById(`${prefix}ResendBtn`);
    if (resendBtn) {
      resendBtn.disabled = true;
      resendBtn.className = "text-[11px] font-bold text-slate-400 cursor-not-allowed";
    }

    function updateDisplay() {
      const vm = String(Math.floor(validity / 60)).padStart(2, "0");
      const vs = String(validity % 60).padStart(2, "0");
      if (timerEl) {
        timerEl.textContent = validity > 0 ? `Valid for ${vm}:${vs}` : "OTP Expired — Click Resend";
        timerEl.className = validity > 60 ? "text-[11px] font-mono font-bold text-emerald-700" : "text-[11px] font-mono font-bold text-rose-600";
      }
      if (resendBtn) {
        if (cooldown > 0) {
          resendBtn.disabled = true;
          resendBtn.textContent = `Resend OTP in ${cooldown}s`;
          resendBtn.className = "text-[11px] font-bold text-slate-400 cursor-not-allowed";
        } else {
          resendBtn.disabled = false;
          resendBtn.textContent = "↻ Resend OTP Now";
          resendBtn.className = "text-[11px] font-extrabold text-indigo-600 hover:underline cursor-pointer";
        }
      }
    }

    updateDisplay();
    _otpIntervals[prefix] = setInterval(() => {
      if (cooldown > 0) cooldown--;
      if (validity > 0) validity--;
      updateDisplay();
      if (validity <= 0) clearInterval(_otpIntervals[prefix]);
    }, 1000);

    if (resendBtn) {
      resendBtn.onclick = async () => {
        if (resendBtn.disabled) return;
        resendBtn.disabled = true;
        resendBtn.textContent = "Sending...";
        try {
          const res = await fetch("/api/auth/otp/resend", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ challenge_id: challengeId, purpose })
          });
          const data = await res.json();
          if (!res.ok) {
            if (alertFn) alertFn(data.detail || "Could not resend OTP.", true);
            return;
          }
          if (data.dev_otp && targetInputId) {
            const inp = document.getElementById(targetInputId);
            if (inp) inp.value = data.dev_otp;
          }
          if (alertFn) alertFn(`Fresh OTP sent via ${data.channels} (valid for 10 mins).`, false);
          window.startTimedOtpCountdown(prefix, challengeId, purpose, targetInputId, alertFn);
        } catch (e) {
          if (alertFn) alertFn("Network error resending OTP.", true);
        }
      };
    }
  };

  // Inject Forgot Password link + panel & Sign-Up timed Resend bar whenever Auth Gate renders
  setInterval(() => {
    const signInForm = document.getElementById("gFormSignIn");
    const passInput = document.getElementById("gInPass");
    if (signInForm && passInput && !document.getElementById("gForgotPassTrigger")) {
      const lbl = passInput.previousElementSibling;
      if (lbl) {
        lbl.className = "flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1.5";
        lbl.innerHTML = `<span>Password</span><button type="button" id="gForgotPassTrigger" class="text-indigo-600 hover:underline font-extrabold normal-case cursor-pointer">Forgot Password?</button>`;
      }

      // Create Forgot Password Recovery Form inside right auth column
      const forgotForm = document.createElement("form");
      forgotForm.id = "gFormForgot";
      forgotForm.className = "hidden space-y-3.5 text-xs";
      forgotForm.innerHTML = `
        <div class="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-900">
          <strong>Account Recovery:</strong> Enter your registered Student or Institution Admin email to receive a 6-digit reset OTP (valid for 10 minutes).
        </div>
        <div>
          <label class="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">Registered Email Address</label>
          <input type="email" id="gFpEmail" required placeholder="student@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50/70 focus:bg-white outline-none focus:border-indigo-600">
        </div>
        <div id="gFpStep2Box" class="hidden space-y-3 p-3.5 rounded-xl bg-emerald-50/80 border border-emerald-300">
          <div class="flex items-center justify-between">
            <span id="gFpTimerText" class="text-[11px] font-mono font-bold text-emerald-700">Valid for 10:00</span>
            <button type="button" id="gFpResendBtn" class="text-[11px] font-bold text-slate-400">Resend OTP in 45s</button>
          </div>
          <div>
            <label class="block text-[10px] font-extrabold uppercase text-emerald-900 mb-1">6-Digit Recovery OTP</label>
            <input type="text" id="gFpOtp" maxlength="6" placeholder="123456" class="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-white font-mono text-center text-base tracking-widest font-bold">
          </div>
          <div>
            <label class="block text-[10px] font-extrabold uppercase text-emerald-900 mb-1">New Password (Min 6 Characters)</label>
            <input type="password" id="gFpNewPass" minlength="6" placeholder="••••••••" class="w-full px-3 py-2 rounded-xl border border-emerald-400 bg-white outline-none">
          </div>
        </div>
        <button type="submit" id="gFpSubmitBtn" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-sm cursor-pointer">Send Password Reset OTP →</button>
        <div class="text-center pt-1">
          <button type="button" id="gFpBackToSignIn" class="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer">← Back to Sign In</button>
        </div>
      `;
      signInForm.insertAdjacentElement("afterend", forgotForm);

      const alertBox = document.getElementById("gAuthAlert");
      const showFpAlert = (msg, isErr = true) => {
        if (!alertBox) return;
        alertBox.className = `p-3.5 rounded-xl text-xs font-semibold border ${isErr ? "bg-rose-50 border-rose-200 text-rose-700" : "bg-emerald-50 border-emerald-200 text-emerald-800"}`;
        alertBox.textContent = msg;
        alertBox.classList.remove("hidden");
      };

      document.getElementById("gForgotPassTrigger").onclick = () => {
        signInForm.classList.add("hidden");
        forgotForm.classList.remove("hidden");
        document.getElementById("gFpEmail").value = document.getElementById("gInEmail")?.value || "";
        const h = document.getElementById("gPanelHeading");
        const s = document.getElementById("gPanelSub");
        if (h) h.textContent = "Reset Your Account Password";
        if (s) s.textContent = "Verify your identity with a time-bound 6-digit OTP.";
      };

      document.getElementById("gFpBackToSignIn").onclick = () => {
        forgotForm.classList.add("hidden");
        signInForm.classList.remove("hidden");
        if (alertBox) alertBox.classList.add("hidden");
      };

      let fpChallengeId = null;
      forgotForm.onsubmit = async (e) => {
        e.preventDefault();
        const email = document.getElementById("gFpEmail").value.trim();
        if (!fpChallengeId) {
          const res = await fetch("/api/auth/forgot-password/init", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email })
          });
          const data = await res.json();
          if (!res.ok) return showFpAlert(data.detail || "Could not send recovery OTP.");
          fpChallengeId = data.challenge_id;
          document.getElementById("gFpStep2Box").classList.remove("hidden");
          document.getElementById("gFpNewPass").required = true;
          if (data.dev_otp) document.getElementById("gFpOtp").value = data.dev_otp;
          document.getElementById("gFpSubmitBtn").textContent = "Verify OTP & Set New Password →";
          showFpAlert(`Recovery OTP sent via ${data.channels}. Valid for 10 minutes.`, false);
          window.startTimedOtpCountdown("gFp", fpChallengeId, "Password Reset", "gFpOtp", showFpAlert);
        } else {
          const res = await fetch("/api/auth/forgot-password/reset", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              challenge_id: fpChallengeId,
              email,
              otp: document.getElementById("gFpOtp").value,
              new_password: document.getElementById("gFpNewPass").value
            })
          });
          const data = await res.json();
          if (!res.ok) return showFpAlert(data.detail || "Password reset failed.");
          fpChallengeId = null;
          forgotForm.classList.add("hidden");
          signInForm.classList.remove("hidden");
          document.getElementById("gInEmail").value = email;
          showFpAlert("Password reset complete! Sign in with your new password.", false);
        }
      };
    }

    // Inject Timed Resend Bar inside Student Sign Up OTP box
    const otpBox = document.getElementById("gOtpVerifyBox");
    if (otpBox && !document.getElementById("gUpTimerRow")) {
      const row = document.createElement("div");
      row.id = "gUpTimerRow";
      row.className = "flex items-center justify-between pt-1.5 border-t border-emerald-200/80";
      row.innerHTML = `
        <span id="gUpTimerText" class="text-[11px] font-mono font-bold text-emerald-700">Valid for 10:00</span>
        <button type="button" id="gUpResendBtn" class="text-[11px] font-bold text-slate-400">Resend OTP in 45s</button>
      `;
      otpBox.appendChild(row);
    }
  }, 250);
})();

// --- INTERCEPT LEGACY UPGRADE MODAL BUTTONS ("Activate" & "Verify" UTR) ---
document.addEventListener("click", async function (e) {
  const btn = e.target.closest("button");
  if (!btn) return;
  const label = (btn.textContent || "").trim();
  const modal = btn.closest("#upgradeModal, #upgradeModalDialog, [id*='upgrade'], .fixed");
  if (!modal || !modal.textContent.includes("Upgrade Plan")) return;

  if (label === "Activate") {
    e.preventDefault();
    e.stopImmediatePropagation();
    const inp = modal.querySelector("input[placeholder*='GOAL'], input[type='text']");
    const code = (inp ? inp.value : "GOALPRO").trim().toUpperCase();
    btn.disabled = true;
    btn.textContent = "Activating...";
    try {
      const tk = localStorage.getItem("goalisb_cbse_token") || localStorage.getItem("cbse_token") || "";
      const res = await fetch("/api/auth/upgrade/voucher", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${tk}` },
        body: JSON.stringify({ code })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.detail || "Invalid voucher code.");
        btn.disabled = false;
        btn.textContent = "Activate";
        return;
      }
      if (data.access_token) localStorage.setItem("goalisb_cbse_token", data.access_token);
      if (data.user) ["goalisb_cbse_user", "cbse_user", "goalisb_user", "auth_user", "user"].forEach(k => localStorage.setItem(k, JSON.stringify(data.user)));
    ["goalisb_cbse_token", "cbse_token", "goalisb_token", "auth_token", "token"].forEach(k => localStorage.setItem(k, data.access_token));
      alert(data.message || "PRO Plan Activated!");
      location.reload();
    } catch (err) {
      alert("Activation error: " + err.message);
      btn.disabled = false;
      btn.textContent = "Activate";
    }
  } else if (label === "Verify") {
    e.preventDefault();
    e.stopImmediatePropagation();
    const inputs = Array.from(modal.querySelectorAll("input"));
    const utrInp = inputs.find(i => (i.placeholder || "").toLowerCase().includes("utr")) || inputs[inputs.length - 1];
    const utr = (utrInp ? utrInp.value : "").trim();
    btn.disabled = true;
    btn.textContent = "Verifying...";
    try {
      const tk = localStorage.getItem("goalisb_cbse_token") || localStorage.getItem("cbse_token") || "";
      const res = await fetch("/api/auth/upgrade/upi", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${tk}` },
        body: JSON.stringify({ utr })
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.detail || "Invalid UTR reference.");
        btn.disabled = false;
        btn.textContent = "Verify";
        return;
      }
      if (data.access_token) localStorage.setItem("goalisb_cbse_token", data.access_token);
      if (data.user) ["goalisb_cbse_user", "cbse_user", "goalisb_user", "auth_user", "user"].forEach(k => localStorage.setItem(k, JSON.stringify(data.user)));
    ["goalisb_cbse_token", "cbse_token", "goalisb_token", "auth_token", "token"].forEach(k => localStorage.setItem(k, data.access_token));
      alert(data.message || "PRO Plan Activated!");
      location.reload();
    } catch (err) {
      alert("Verification error: " + err.message);
      btn.disabled = false;
      btn.textContent = "Verify";
    }
  }
}, true);

// --- SINGLE-LINE COMPACT HEADER ENFORCEMENT ---
(function enforceSingleLineHeader() {
  const style = document.createElement("style");
  style.textContent = `
    header, header > div { flex-wrap: nowrap !important; }
    header button, header select, header span, #goalisbTrialCountdownBadge { white-space: nowrap !important; }
    #goalisbTrialCountdownBadge { padding: 4px 10px !important; font-size: 11px !important; }
    header .text-xs { font-size: 11px !important; }
    header button, header select { padding-top: 4px !important; padding-bottom: 4px !important; }
  `;
  document.head.appendChild(style);
})();

// --- PERSISTENT HEADER SYNC (MUTATION OBSERVER) ---
(function attachHeaderSyncObserver() {
  function syncHeaderButtons() {
    const user = (() => { try { return JSON.parse(localStorage.getItem("goalisb_cbse_user") || "null"); } catch { return null; } })();
    const token = localStorage.getItem("goalisb_cbse_token") || "";
    if (!user || !token) return;

    document.querySelectorAll("header button").forEach(btn => {
      const txt = (btn.textContent || "").replace(/\s+/g, " ").trim();
      if (txt.includes("Sign In") && !btn.dataset.exitBound) {
        btn.dataset.exitBound = "1";
        btn.innerHTML = "🚪 Exit";
        btn.className = "px-3 py-1 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 cursor-pointer whitespace-nowrap";
        btn.title = "Log out and return to Portal Sign In / Sign Up";
      }
    });
  }
  setInterval(syncHeaderButtons, 300);
  if (document.body) {
    new MutationObserver(syncHeaderButtons).observe(document.body, { childList: true, subtree: true });
  }
})();

// --- PERMANENT LIGHT MODE ENFORCEMENT (Dark Mode Removed) ---
(function enforcePermanentLightMode() {
  localStorage.removeItem("theme");
  localStorage.removeItem("darkMode");
  localStorage.removeItem("cbse_theme");
  document.documentElement.classList.remove("dark", "dark-theme", "dark-mode");
        
  document.body?.classList.remove("dark", "dark-theme", "dark-mode");

  function stripDarkToggle() {
    document.documentElement.classList.remove("dark", "dark-theme", "dark-mode");
        
    document.body?.classList.remove("dark", "dark-theme", "dark-mode");
    document.querySelectorAll("header button, button").forEach(btn => {
      const t = (btn.textContent || "").trim();
      if (t.includes("Dark Mode") || t.includes("Light Mode")) {
        btn.remove();
      }
    });
  }
  stripDarkToggle();
  setInterval(stripDarkToggle, 400);
})();



// --- FIT RIGHT AUTH PANEL CLEANLY ABOVE TASKBAR ---
(function fitAuthRightPanelViewport() {
  const st = document.createElement("style");
  st.textContent = `
    #goalisbMandatoryAuthGate > header { padding-top: 0.5rem !important; padding-bottom: 0.5rem !important; }
    #goalisbMandatoryAuthGate section:last-of-type { padding-top: 0.75rem !important; padding-bottom: 0.75rem !important; justify-content: flex-start !important; }
    #goalisbMandatoryAuthGate section:last-of-type h2 { font-size: 1.35rem !important; margin-bottom: 0.15rem !important; }
    #goalisbMandatoryAuthGate #gFormSignIn { gap: 0.6rem !important; }
  `;
  document.head.appendChild(st);
})();

// --- COHESIVE LIGHT-MODE ACADEMIC SHOWCASE THEME ---
(function applyLightAcademicShowcaseTheme() {
  const st = document.createElement("style");
  st.textContent = `
    #goalisbMandatoryAuthGate {
      background: #f8fafc !important;
      color: #0f172a !important;
    }
    #goalisbMandatoryAuthGate > header {
      background: #ffffff !important;
      border-bottom: 1px solid #e2e8f0 !important;
      color: #0f172a !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type {
      background: linear-gradient(145deg, #f8fafc 0%, #eef2ff 55%, #e0e7ff 100%) !important;
      border-right: 1px solid #e2e8f0 !important;
      color: #0f172a !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type h1 {
      color: #0f172a !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type h3,
    #goalisbMandatoryAuthGate section:first-of-type .text-2xl {
      color: #1e1b4b !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type p,
    #goalisbMandatoryAuthGate section:first-of-type .text-slate-400,
    #goalisbMandatoryAuthGate section:first-of-type .text-xs {
      color: #475569 !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type .text-indigo-300 {
      color: #4338ca !important;
    }
    #goalisbMandatoryAuthGate section:first-of-type .rounded-2xl {
      background: rgba(255, 255, 255, 0.92) !important;
      border: 1px solid #cbd5e1 !important;
      box-shadow: 0 4px 14px rgba(15, 23, 42, 0.04) !important;
    }
    #goalisbMandatoryAuthGate section:last-of-type {
      background: #ffffff !important;
      color: #0f172a !important;
    }
  `;
  document.head.appendChild(st);
})();

// --- FINAL UNIFIED SIGN-IN WITH CLEAR STATUS BANNERS ---
window.goalisbSubmitSignIn = async function (ev) {
  if (ev) { ev.preventDefault(); ev.stopPropagation(); }
  const emailEl = document.getElementById("gInEmail");
  const passEl = document.getElementById("gInPass");
  const clsEl = document.getElementById("gInClass");
  const form = document.getElementById("gFormSignIn");
  const btn = form ? form.querySelector("button") : null;

  const email = (emailEl ? emailEl.value : "").trim();
  const password = passEl ? passEl.value : "";
  const student_class = parseInt(clsEl ? clsEl.value : "12", 10);

  let banner = document.getElementById("gSignInStatusBanner");
  if (!banner && form) {
    banner = document.createElement("div");
    banner.id = "gSignInStatusBanner";
    form.prepend(banner);
  }

  if (!email || !password) {
    if (banner) {
      banner.className = "p-3 rounded-xl text-xs font-semibold border mb-2 bg-rose-50 text-rose-700 border-rose-200";
      banner.textContent = "Please enter both your registered email address and password.";
    }
    return false;
  }

  if (btn) { btn.disabled = true; btn.textContent = "Signing in..."; }
  if (banner) {
    banner.className = "p-3 rounded-xl text-xs font-semibold border mb-2 bg-indigo-50 text-indigo-700 border-indigo-200";
    banner.textContent = `Signing into Class ${student_class} workspace...`;
  }

  try {
    const res = await fetch("/api/auth/student/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, student_class })
    });
    const data = await res.json();
    if (!res.ok) {
      if (banner) {
        banner.className = "p-3 rounded-xl text-xs font-semibold border mb-2 bg-rose-50 text-rose-700 border-rose-200";
        banner.textContent = data.detail || "Invalid email, enrolled class, or password.";
      }
      if (btn) { btn.disabled = false; btn.textContent = "Sign In to Workspace →"; }
      return false;
    }
    localStorage.setItem("goalisb_cbse_token", data.access_token);
    ["goalisb_cbse_user", "cbse_user", "goalisb_user", "auth_user", "user"].forEach(k => localStorage.setItem(k, JSON.stringify(data.user)));
    ["goalisb_cbse_token", "cbse_token", "goalisb_token", "auth_token", "token"].forEach(k => localStorage.setItem(k, data.access_token));
    if (banner) {
      banner.className = "p-3 rounded-xl text-xs font-semibold border mb-2 bg-emerald-50 text-emerald-700 border-emerald-200";
      banner.textContent = "Authenticated! Opening your workspace...";
    }
    location.reload();
  } catch (err) {
    if (banner) {
      banner.className = "p-3 rounded-xl text-xs font-semibold border mb-2 bg-rose-50 text-rose-700 border-rose-200";
      banner.textContent = "Network error: " + err.message;
    }
    if (btn) { btn.disabled = false; btn.textContent = "Sign In to Workspace →"; }
  }
  return false;
};

setInterval(() => {
  const form = document.getElementById("gFormSignIn");
  if (form) {
    form.noValidate = true;
    form.onsubmit = window.goalisbSubmitSignIn;
    const btn = form.querySelector("button");
    if (btn) {
      btn.type = "button";
      btn.onclick = window.goalisbSubmitSignIn;
    }
  }
}, 250);

window.goalisbApplyEnrolledClass = function (clsNum) {
  const targetCls = String(clsNum || "12");
  localStorage.setItem("cbse_selected_class", targetCls);
  localStorage.setItem("selectedClass", targetCls);

  // Update header CLASS badge text
  document.querySelectorAll("header span, header div, header button").forEach(el => {
    const t = (el.textContent || "").trim();
    if (/^CLASS\s*(10|11|12)$/i.test(t) && el.childNodes.length === 1) {
      el.textContent = "CLASS " + targetCls;
    }
  });

  // Trigger native class switcher if exposed on window or select dropdown
  if (typeof window.selectClass === "function") {
    try { window.selectClass(parseInt(targetCls, 10)); } catch (e) {}
  } else if (typeof window.switchClass === "function") {
    try { window.switchClass(parseInt(targetCls, 10)); } catch (e) {}
  }
  const clsSelect = document.querySelector("select[id*='class' i], select[name*='class' i]");
  if (clsSelect && !clsSelect.closest("#goalisbMandatoryAuthGate") && clsSelect.value !== targetCls) {
    clsSelect.value = targetCls;
    clsSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }
};

// --- STABLE NON-FLICKERING INSTITUTIONAL / PRO HEADER & UPGRADE GUARD ---
(function enforceStableHeaderAndUpgrade() {
  function applyHeaderState() {
    let u = null;
    try { u = JSON.parse(localStorage.getItem("goalisb_cbse_user") || "null"); } catch {}
    if (!u) return;

    const instCode = (u.school_code || u.institution_code || "").trim();
    const isPro = Boolean(u.plan_tier === "pro" || u.is_pro);
    const isInstitutional = Boolean(instCode && instCode.toUpperCase() !== "NONE" && instCode.toUpperCase() !== "DIRECT");

    document.querySelectorAll("header button, header span, header div").forEach(el => {
      const txt = (el.textContent || "").trim();
      if (isInstitutional && (txt === instCode || txt === "🏫 " + instCode)) {
        const targetLabel = "🏫 Institutional: " + instCode + " (Active)";
        if (txt !== targetLabel) el.textContent = targetLabel;
        el.style.pointerEvents = "none";
      }
      if (!isInstitutional) {
      document.querySelectorAll("header button, header span, header div").forEach(el => {
        const t = (el.textContent || "").trim();
        if (t.includes("DPS-RKP") || t.startsWith("🏫 Institutional:")) {
          el.style.setProperty("display", "none", "important");
        }
      });
    }
        if ((isPro || isInstitutional) && txt === "Upgrade") {
        el.style.setProperty("display", "none", "important");
      }
    });

    document.querySelectorAll("h2, h3").forEach(h => {
      if ((h.textContent || "").trim() === "Upgrade to GOALisB PRO") {
        const legacyOverlay = h.closest("div.fixed");
        if (legacyOverlay) legacyOverlay.remove();
      }
    });
  }

  document.addEventListener("click", function (e) {
    const btn = e.target.closest("button");
    if (btn && btn.closest("header") && (btn.textContent || "").trim() === "Upgrade") {
      if (typeof window.openUnifiedUpgradeModal === "function") {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.openUnifiedUpgradeModal();
      }
    }
  }, true);

  applyHeaderState();
  const obs = new MutationObserver(applyHeaderState);
  if (document.body) obs.observe(document.body, { childList: true, subtree: true, characterData: true });
})();

// --- DOM-LEVEL PRO ACTIVE LOCK (Removes Upgrade & Duplicate Exit Buttons) ---
(function lockProActiveHeaderState() {
  function enforceProHeader() {
    const header = document.querySelector("header");
    if (!header) return;

    let u = null;
    try { u = JSON.parse(localStorage.getItem("goalisb_cbse_user") || "null"); } catch {}

    const headerText = header.textContent || "";
    const domHasPro = headerText.includes("PRO Active");
    const instCode = (u?.school_code || u?.institution_code || "").trim();
    const isInstitutional = Boolean(instCode && instCode.toUpperCase() !== "NONE" && instCode.toUpperCase() !== "DIRECT");
    const isPro = Boolean(domHasPro || u?.plan_tier === "pro" || u?.plan_tier === "PRO" || u?.is_pro);

    if (domHasPro && u && u.plan_tier !== "PRO") {
      u.plan_tier = "PRO";
      u.is_pro = true;
      ["goalisb_cbse_user", "cbse_user", "goalisb_user", "auth_user", "user"].forEach(k => localStorage.setItem(k, JSON.stringify(u)));
    }

    // Remove Upgrade button completely when PRO or Institutional
    if (isPro || isInstitutional) {
      header.querySelectorAll("button, a").forEach(el => {
        if ((el.textContent || "").trim() === "Upgrade") {
          el.remove();
        }
      });
    }

    // Keep only ONE Exit button (remove duplicate white Exit pill)
    const exitBtns = Array.from(header.querySelectorAll("button, a"))
      .filter(el => (el.textContent || "").trim() === "Exit");
    if (exitBtns.length > 1) {
      exitBtns.slice(1).forEach(dup => dup.remove());
    }

    // Update "(7-Day Free Trial)" sub-label next to CLASS badge when PRO or Institutional
    if (isPro || isInstitutional) {
      header.querySelectorAll("span, div").forEach(el => {
        if (el.children.length === 0 && (el.textContent || "").includes("(7-Day Free Trial)")) {
          const name = (u?.full_name && u.full_name !== "Direct Learner") ? u.full_name : "PRO Scholar";
          el.textContent = isInstitutional ? `${name} (${instCode})` : `${name} (PRO Active)`;
        }
      });
    }
  }

  enforceProHeader();
  setInterval(enforceProHeader, 250);
})();

// --- PREVENT PREMATURE EMPTY-OTP VERIFICATION SUBMIT ---
(function guardOtpStageTransition() {
  document.addEventListener("submit", function (e) {
    const form = e.target;
    if (!form || !form.closest("#goalisbMandatoryAuthGate")) return;
    const otpInput = form.querySelector('input[placeholder*="123456"], input[maxlength="6"]');
    if (otpInput && otpInput.offsetParent !== null) {
      const codeVal = (otpInput.value || "").replace(/\D/g, "");
      if (codeVal.length !== 6) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    }
  }, true);

  setInterval(() => {
    const gate = document.getElementById("goalisbMandatoryAuthGate");
    if (!gate) return;
    const otpInput = gate.querySelector('input[placeholder*="123456"], input[maxlength="6"]');
    if (otpInput && otpInput.offsetParent !== null && !(otpInput.value || "").trim()) {
      gate.querySelectorAll("div, p, span").forEach(el => {
        if (el.children.length === 0 && (el.textContent || "").trim() === "Incorrect 6-digit OTP code.") {
          el.textContent = "✅ 6-digit OTP sent! Enter the code from your email/SMS below.";
          el.style.color = "#047857";
        }
      });
    }
  }, 250);
})();
