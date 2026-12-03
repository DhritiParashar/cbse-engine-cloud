// EXPANDED YOUNGER-READER 6-PILLAR NCERT MASTER STUDY GUIDE RENDERER (CBSE CLASS 9-12)
window.renderCbseExpandedSixPillars = function (ch) {
  if (!ch) return "";
  const rawOverview = String(ch.overview || ch.desc || "");
  const cleanText = rawOverview.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const sentences = cleanText.split(/(?<=[.!?])\s+/).filter(Boolean);

  const storyIntro = sentences.length > 2
    ? sentences.slice(0, Math.ceil(sentences.length / 2)).join(" ")
    : (cleanText || `${ch.name} is a core NCERT chapter carrying ${ch.weight || 6} marks in the CBSE Board Examination.`);

  const conceptBridge = sentences.length > 2
    ? sentences.slice(Math.ceil(sentences.length / 2)).join(" ")
    : `How to Think About This Chapter: Start every CBSE board solution by writing down what is GIVEN, stating the exact NCERT theorem or formula by name, showing every intermediate algebraic or logical step clearly, and boxing the final answer with proper SI units.`;

  const traps = (ch.errorFinder && Array.isArray(ch.errorFinder.traps)) ? ch.errorFinder.traps : [];
  const examTip = (ch.vernacular && ch.vernacular.English)
    ? ch.vernacular.English
    : "Write all intermediate steps clearly—CBSE awards fractional step marks (0.5M + 1M + 1M) even if a final arithmetic slip occurs.";

  const trapsHtml = traps.length
    ? `<div class="space-y-2 mt-2">` + traps.map((tp, i) => `
        <div class="p-3 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-rose-200 dark:border-rose-900/50 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
          <strong class="text-rose-700 dark:text-rose-300">Board Trap #${i + 1} — ${tp.title} (${tp.severity || "1 Mark Risk"}):</strong>
          <span class="block mt-0.5 text-slate-700 dark:text-slate-300">${tp.explanation}</span>
        </div>
      `).join("") + `</div>`
    : `<div class="p-3 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-rose-200 dark:border-rose-900/50 text-xs text-slate-800 dark:text-slate-200 leading-relaxed mt-2">
        <strong class="text-rose-700 dark:text-rose-300">Common Board Deduction — Skipping Reason Brackets &amp; Units:</strong>
        <span class="block mt-0.5 text-emerald-700 dark:text-emerald-300 font-semibold">Board Guardrail: Always state the theorem name in brackets (e.g., '[By Basic Proportionality Theorem]') and include physical units (cm, sq. units, km/h) in your concluding line.</span>
      </div>`;

  const pillars = [
    {
      num: "01",
      title: "Intuitive Story & NCERT Real-World Foundation (Why We Learn This)",
      cls: "border-indigo-300 dark:border-indigo-500/30 bg-indigo-50/75 dark:bg-indigo-950/30",
      tag: "text-indigo-700 dark:text-indigo-300",
      body: `<p class="text-xs md:text-sm text-slate-800 dark:text-slate-200 leading-relaxed mt-2">${storyIntro}</p>`
    },
    {
      num: "02",
      title: "Deep Concept Bridge: Visualizing the Idea Before Memorizing Formulas",
      cls: "border-emerald-300 dark:border-emerald-500/30 bg-emerald-50/75 dark:bg-emerald-950/30",
      tag: "text-emerald-700 dark:text-emerald-300",
      body: `<p class="text-xs md:text-sm text-slate-800 dark:text-slate-200 leading-relaxed mt-2">${conceptBridge}</p>`
    },
    {
      num: "03",
      title: "Complete NCERT Syllabus Map & Question Formats (1M to 5M)",
      cls: "border-sky-300 dark:border-sky-500/30 bg-sky-50/75 dark:bg-sky-950/30",
      tag: "text-sky-700 dark:text-sky-300",
      body: `
        <div class="space-y-2 mt-2 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-sky-200 dark:border-slate-800">
            <strong>[Section A • 1-Mark MCQs &amp; Assertion-Reason]:</strong> Direct definition checks, formula conditions, and graph/diagram identification from NCERT Examples.
          </div>
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-sky-200 dark:border-slate-800">
            <strong>[Sections B &amp; C • 2-Mark &amp; 3-Mark Standard Proofs]:</strong> Step-by-step NCERT Exercise derivations requiring clear Given, To Prove, and Proof blocks.
          </div>
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-sky-200 dark:border-slate-800">
            <strong>[Sections D &amp; E • 5-Mark Long Answers &amp; 4-Mark Case Studies]:</strong> Real-life application word problems and multi-part competency passages.
          </div>
        </div>
      `
    },
    {
      num: "04",
      title: "CBSE Step-Marking Rubric & Examiner Presentation Rules",
      cls: "border-violet-300 dark:border-violet-500/30 bg-violet-50/75 dark:bg-violet-950/30",
      tag: "text-violet-700 dark:text-violet-300",
      body: `
        <div class="space-y-2 mt-2 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-violet-200 dark:border-slate-800">
            <strong>Step 1 (0.5 – 1.0 Mark):</strong> Neat labeled diagram (for Geometry/Mensuration/Optics/Bio) + explicit 'Given' and 'Formula' statement.
          </div>
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-violet-200 dark:border-slate-800">
            <strong>Step 2 (1.5 – 2.5 Marks):</strong> Clean line-by-line substitution and algebraic simplification without skipping steps.
          </div>
          <div class="p-2.5 rounded-lg bg-white/95 dark:bg-slate-950/70 border border-violet-200 dark:border-slate-800">
            <strong>Step 3 (0.5 – 1.0 Mark):</strong> Explicit rejection of invalid/negative roots + boxed concluding statement with units.
          </div>
        </div>
      `
    },
    {
      num: "05",
      title: "Common Student Mistakes & Half-Mark Deduction Guardrails",
      cls: "border-rose-300 dark:border-rose-500/30 bg-rose-50/75 dark:bg-rose-950/30",
      tag: "text-rose-700 dark:text-rose-300",
      body: trapsHtml
    },
    {
      num: "06",
      title: "Board Exam Pacing & Chapter Mastery Checklist",
      cls: "border-amber-300 dark:border-amber-500/30 bg-amber-50/75 dark:bg-amber-950/30",
      tag: "text-amber-700 dark:text-amber-300",
      body: `
        <div class="space-y-1.5 mt-1.5 text-xs text-slate-800 dark:text-slate-200 leading-relaxed">
          <p><strong>Examiner Insider Tip:</strong> ${examTip}</p>
          <p><strong>Recommended Study Flow:</strong> Read all 6 Pillars above &rarr; Study the worked formulas &amp; proofs in the next two sub-tabs &rarr; Solve all 12 Chapter Diagnostic questions before taking a timed mock.</p>
        </div>
      `
    }
  ];

  return `
    <div class="space-y-4">
      <div class="space-y-3.5">` + pillars.map(p => `
        <div class="p-4 rounded-xl border ${p.cls}">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-mono text-[10px] font-extrabold ${p.tag}">PILLAR ${p.num}</span>
            <span class="text-xs font-extrabold uppercase tracking-wide ${p.tag}">${p.title}</span>
          </div>
          ${p.body}
        </div>
      `).join("") + `</div>
      ${ch.overview ? `<div class="pt-2 border-t border-slate-800/40">${ch.overview}</div>` : ""}
    </div>
  `;
};

﻿// js/modules/tab1_mastery.js - NCERT Mastery Engine (Modular Architecture)
(function() {
    let activeSubTab = 0; // 0: Overview/Intuition, 1: Fundamentals/Formulas, 2: Derivations/Proofs, 3: Diagnostics

    function getRegistry() {
        if (window.curriculumBridge) return window.curriculumBridge.getRegistry();
        const subj = (window.store && window.store.state && window.store.state.subject) || 'MATH';
        if (subj === 'SCI' && window.scienceChapterRegistry) return window.scienceChapterRegistry;
        if (subj === 'SST' && window.sstChapterRegistry) return window.sstChapterRegistry;
        return window.mathChapterRegistry || {};
    }

    function getActiveChapterRecord() {
        const reg = getRegistry();
        const activeKey = (window.store && window.store.state && window.store.state.activeChapterKey) || 
                          (window.store && window.store.state && window.store.state.activeChapter 
                              ? `M10_CH${String(window.store.state.activeChapter).padStart(2, '0')}` 
                              : Object.keys(reg)[0]);
        return reg[activeKey] || Object.values(reg)[0];
    }

    window.tab1 = {
        renderSidebar: function() {
            const listEl = document.getElementById('chapterList');
            if (!listEl) return;

            const reg = getRegistry();
            const activeCh = getActiveChapterRecord();
            const keys = Object.keys(reg);

            listEl.innerHTML = keys.map(key => {
                const ch = reg[key];
                const isActive = (ch.code === activeCh.code || ch.name === activeCh.name);
                return `
                    <div data-chapter-key="${key}" class="chapter-item group p-3.5 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        isActive 
                        ? 'bg-indigo-950/70 border-indigo-500 text-white shadow-md' 
                        : 'bg-surface border-slate-800 hover:border-slate-700 text-slate-300'
                    }">
                        <div class="flex-1 pr-2 truncate">
                            <div class="text-[10px] font-bold uppercase tracking-wider ${isActive ? 'text-indigo-400' : 'text-slate-500'}">
                                ${ch.code || key}
                            </div>
                            <div class="text-xs font-bold truncate mt-0.5">${ch.name}</div>
                        </div>
                        <span class="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400 font-semibold whitespace-nowrap">
                            ${ch.weight || ch.weightage || '6'} Marks
                        </span>
                    </div>
                `;
            }).join('');

            // Full unlocked chapter navigation synchronized with global selectChapter & Tab 3/5/6
            listEl.querySelectorAll('.chapter-item').forEach(item => {
                item.addEventListener('click', () => {
                    const chKey = item.getAttribute('data-chapter-key');
                    if (window.store) {
                        window.store.state.activeChapterKey = chKey;
                        const keys = Object.keys(getRegistry());
                        const idx = Math.max(0, keys.indexOf(chKey)) + 1;
                        window.store.state.activeChapter = idx;
                        window.store.state.activeChapterId = idx;
                    }
                    try { window.currentChapter = chKey; currentChapter = chKey; } catch (e) {}
                    if (typeof window.selectChapter === 'function') {
                        window.selectChapter(chKey);
                    }
                    if (typeof window.populateEvalProblems === 'function') window.populateEvalProblems();
                    if (typeof window.renderEvalProblems === 'function') window.renderEvalProblems();
                    if (typeof window.loadTab3Problems === 'function') window.loadTab3Problems();
                    const activeTab = (window.store && window.store.state && window.store.state.activeTab) || 1;
                    if (activeTab === 2 && window.tab2) window.tab2.render();
                    if (activeTab === 3 && window.tab3 && document.getElementById('evalProblemSelect') === null) window.tab3.render();
                    if (activeTab === 5 && window.tab5) window.tab5.render();
                    this.renderSidebar();
                    this.renderContent();
                });
            });
        },

        setSubTab: function(subIdx) {
            activeSubTab = subIdx;
            this.renderContent();
        },

        renderContent: function() {
            const container = document.getElementById('workspace-1');
            if (!container) return;

            const ch = getActiveChapterRecord();
            if (!ch) return;

            const subTabs = [
                { id: 0, icon: '🧭', label: 'Intuition & Concept Map' },
                { id: 1, icon: '🧩', label: 'Fundamentals & Core Formulas' },
                { id: 2, icon: '📄', label: 'Derivations & Worked Proofs' },
                { id: 3, icon: '📋', label: 'Chapter Diagnostics' }
            ];

            const subTabsNav = subTabs.map(t => {
                const isActive = (activeSubTab === t.id);
                return `
                    <button type="button" onclick="window.tab1.setSubTab(${t.id})" class="pb-2.5 px-3 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap border-b-2 ${
                        isActive 
                        ? 'border-indigo-500 text-indigo-400 font-bold' 
                        : 'border-transparent text-slate-400 hover:text-white'
                    }">
                        <span>${t.icon}</span> <span>${t.label}</span>
                    </button>
                `;
            }).join('');

            let subContent = '';
            if (activeSubTab === 0) {
                subContent = window.renderCbseExpandedSixPillars(ch);
            } else if (activeSubTab === 1) {
                subContent = ch.exp1 || `<div class="p-5 rounded-2xl bg-[#121927] border border-slate-800"><p class="text-xs text-slate-300">Core formulas and principles loaded.</p></div>`;
            } else if (activeSubTab === 2) {
                subContent = ch.exp2 || `<div class="p-5 rounded-2xl bg-[#121927] border border-slate-800"><p class="text-xs text-slate-300">Standard board derivations loaded.</p></div>`;
            } else if (activeSubTab === 3) {
                const diags = ch.diagnostics || [];
                subContent = `
                    <div class="space-y-4">
                        ${ch.vernacular && ch.vernacular.English ? `
                            <div class="p-4 rounded-xl bg-amber-950/30 border border-amber-900/40 text-xs text-amber-200 flex items-start gap-3">
                                <span class="text-lg">💡</span>
                                <div><strong class="font-bold">CBSE Exam Tip (English): </strong>${ch.vernacular.English}</div>
                            </div>
                        ` : ''}
                        ${diags.length > 0 ? diags.map((d, i) => `
                            <div class="p-5 rounded-xl bg-surface border border-slate-800 space-y-3">
                                <div class="flex items-center justify-between text-xs text-slate-500">
                                    <span class="font-bold text-white">Question ${i + 1}</span>
                                    <span class="px-2 py-0.5 rounded bg-amber-900/50 text-amber-400 font-semibold border border-amber-800">${d.difficulty || 'Board Standard'}</span>
                                </div>
                                <p class="text-xs sm:text-sm font-semibold text-slate-200">${d.q || d.text || ''}</p>
                                <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                                    ${(d.options || []).map(opt => `
                                        <div class="p-2.5 rounded-lg border border-slate-700 bg-surfaceLight text-slate-300">${opt}</div>
                                    `).join('')}
                                </div>
                            </div>
                        `).join('') : '<p class="text-xs text-slate-500">Diagnostic exercises loaded.</p>'}
                    </div>
                `;
            }

            container.innerHTML = `
                <div class="space-y-6">
                    <!-- Chapter Banner -->
                    <div class="p-6 rounded-2xl bg-surface border border-slate-800 shadow-lg space-y-3 relative overflow-hidden">
                        <div class="flex items-center justify-between flex-wrap gap-2">
                            <span class="px-2.5 py-1 rounded text-xs font-bold bg-indigo-900/50 text-indigo-300 border border-indigo-800/50">
                                ${ch.code || 'NCERT Topic'}
                            </span>
                            <span class="text-xs font-semibold text-emerald-400 px-3 py-1 rounded-full border border-emerald-900/50 bg-emerald-900/20">
                                Board Weightage: ${ch.weight || '6'} Marks
                            </span>
                        </div>
                        <h2 class="text-2xl sm:text-3xl font-black text-white tracking-tight">${ch.name}</h2>
                        <p class="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-3xl">${ch.desc || ''}</p>
                    </div>

                    <!-- Subtabs Bar -->
                    <div class="flex border-b border-slate-800 gap-2 overflow-x-auto">
                        ${subTabsNav}
                    </div>

                    <!-- Dynamic Subtab Content -->
                    <div class="space-y-6 pt-1">
                        ${subContent}
                    </div>
                </div>
            `;

            if (window.renderMathInElement) {
                renderMathInElement(container, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false }
                    ]
                });
            }
        },

        render: function() {
            this.renderSidebar();
            this.renderContent();
        }
    };
})();
