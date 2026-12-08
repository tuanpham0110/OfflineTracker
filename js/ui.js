/* OFFLINE TRACKER — reusable UI components.
   Every repeated piece of interface is built here, so all pages share the same markup and classes.
   Component → CSS block in styles.css:
     icon()        any line icon
     stat()        5.12 Stats          fact()     5.12 Facts
     empty()       5.15 Empty state    state()    6 State page
     bars()/cols() 5.13 Charts         (entry(), 5.14 Log entries, is in app.js)
     choiceGroup() 5.9/5.10 Form field with chips
     errorSummary() 5.11 Alerts        setLoading() 5.5 Buttons
     toast(), dialog helpers, confirm  5.17/5.18 */
(function () {
    'use strict';

    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const $ = (s, r) => (r || document).querySelector(s);
    const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

    // ---- Icons (Lucide-style line icons, 24px grid, stroke 2) ----
    const ICONS = {
        plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
        x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        check: '<path d="M20 6 9 17l-5-5"/>',
        arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
        arrowLeft: '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
        menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
        clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
        home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
        book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
        bookOpen: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
        flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
        pencil: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
        pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
        download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
        image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
        file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
        refresh: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
        info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
        alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
        list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
        play: '<circle cx="12" cy="12" r="10"/><path d="m10 8 6 4-6 4z"/>',
        walk: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
        music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
        users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
        history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
        logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
        sparkle: '<path d="M12 3v4"/><path d="M12 17v4"/><path d="M3 12h4"/><path d="M17 12h4"/>',
    };
    const icon = (name) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
    const hydrate = (root) => $$('i[data-icon]', root).forEach((el) => { el.outerHTML = icon(el.dataset.icon); });

    // ---- Data display ----
    const stat = (value, label, opts = {}) =>
        `<div class="stat ${opts.primary ? 'stat--primary' : ''}"><span class="stat__v ${opts.text ? 'stat__v--text' : ''}">${esc(value)}</span><span class="stat__k">${esc(label)}</span></div>`;

    const fact = (label, value, small) =>
        `<div class="fact"><div class="fact__k">${esc(label)}</div><div class="fact__v ${small ? 'fact__v--sm' : ''}">${esc(value)}</div></div>`;

    const empty = ({ icon: ic = 'bookOpen', title, text = '', action = '' }) =>
        `<div class="empty"><div class="empty__icon">${icon(ic)}</div><p class="empty__title">${esc(title)}</p>${text ? `<p class="empty__text">${esc(text)}</p>` : ''}${action}</div>`;

    const state = ({ icon: ic, title, text, actions }) =>
        `<div class="state"><div class="empty__icon">${icon(ic)}</div><h1 class="t-h1">${esc(title)}</h1><p class="t-lead">${esc(text)}</p><div class="btn-group">${actions}</div></div>`;

    const bars = (rows) => {
        const max = Math.max(1, ...rows.map((r) => r.n));
        return `<div class="bars">${rows.map((r) => `<div class="bars__r"><span class="bars__l" title="${esc(r.label)}">${esc(r.label)}</span><span class="bars__t"><i data-w="${(r.n / max) * 100}"></i></span><span class="bars__n">${r.n}</span></div>`).join('')}</div>`;
    };

    // Bar lengths come in data-w / data-h and are set through the CSSOM once the markup is in
    // the page: inline style="" attributes would need 'unsafe-inline' in the CSP.
    function sizeCharts(root) {
        $$('[data-w]', root).forEach((el) => { el.style.width = el.dataset.w + '%'; });
        $$('[data-h]', root).forEach((el) => { el.style.height = el.dataset.h + '%'; });
    }

    const cols = (rows, aria) => {
        const max = Math.max(1, ...rows.map((r) => r.n));
        return `<div class="cols" role="img" aria-label="${esc(aria)}">${rows.map((r) => `<div class="cols__c"><span class="cols__n">${r.n || ''}</span><span class="cols__b ${r.n ? '' : 'is-zero'}" data-h="${r.n ? (r.n / max) * 100 : 1}" title="${esc(r.title)}: ${r.n}"></span></div>`).join('')}</div>` +
            `<div class="cols__labels" aria-hidden="true">${rows.map((r) => `<span>${esc(r.label)}</span>`).join('')}</div>`;
    };

    // ---- Forms ----
    const choiceGroup = ({ name, legend, options, type = 'radio', list = false, required = true, checked = [] }) => `
        <fieldset class="field" data-group="${name}" id="g-${name}">
            <legend class="field__label">${legend}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</legend>
            <div class="chips ${list ? 'chips--list' : ''}">${options.map((o) => `<label class="chip"><input type="${type}" name="${name}" value="${esc(o.v)}"${checked.includes(o.v) ? ' checked' : ''}${required && type === 'radio' ? ' aria-required="true"' : ''}><span>${icon('check')}${esc(o.l)}</span></label>`).join('')}</div>
            <p class="field__error" id="ge-${name}">${icon('alert')}<span>Hãy chọn một đáp án.</span></p>
        </fieldset>`;

    // Scripted scrolls ignore the CSS scroll-behavior rule, so they check the setting themselves.
    const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const scrollBehavior = () => (motionQuery && motionQuery.matches ? 'auto' : 'smooth');

    // errors: [{ id: fieldId, label: 'message' }]
    function errorSummary(box, errors, title) {
        if (!errors.length) { box.hidden = true; box.innerHTML = ''; return; }
        box.innerHTML = `${icon('alert')}<div><strong>${esc(title || `Còn ${errors.length} mục cần hoàn thành`)}</strong><ul>${errors.map((e) => `<li><button type="button" class="linklike" data-jump="${esc(e.id)}">${esc(e.label)}</button></li>`).join('')}</ul></div>`;
        box.hidden = false;
        $$('[data-jump]', box).forEach((b) => b.addEventListener('click', () => {
            const f = document.getElementById(b.dataset.jump);
            if (!f) return;
            f.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
            const inp = $('input, select, textarea', f) || f;
            inp.focus({ preventScroll: true });
        }));
    }
    // Adds or removes one id in an aria-describedby list, keeping the others (e.g. a hint).
    function describedBy(node, id, on) {
        const ids = (node.getAttribute('aria-describedby') || '').split(/\s+/).filter((x) => x && x !== id);
        if (on) ids.push(id);
        if (ids.length) node.setAttribute('aria-describedby', ids.join(' ')); else node.removeAttribute('aria-describedby');
    }
    // The error text is linked with aria-describedby only while the field is invalid: a hidden
    // element referenced there is still read out, so a permanent link would announce
    // "Hãy chọn…" on every visit to a field that is fine.
    function markField(el, invalid) {
        el.classList.toggle('is-invalid', !!invalid);
        $$('input', el).forEach((i) => { if (invalid) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); });
        const err = $('.field__error[id]', el);
        if (!err) return;
        const targets = $$('input, textarea, select', el).filter((i) => i.type !== 'radio' && i.type !== 'checkbox');
        if (el.tagName === 'FIELDSET') targets.unshift(el);
        targets.forEach((t) => describedBy(t, err.id, !!invalid));
    }

    function setLoading(btn, on, label) {
        if (!btn) return;
        if (on) {
            btn.dataset.label = btn.innerHTML;
            btn.classList.add('is-loading'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
            if (label) btn.innerHTML = `<span>${esc(label)}</span>`;
        } else {
            btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy'); btn.disabled = false;
            if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
        }
    }

    // ---- Toast (status messages) ----
    let toastTimer = null;
    function toast(msg, opts = {}) {
        const t = $('#toast'), b = $('#toast-action');
        t.classList.toggle('toast--error', opts.type === 'error');
        t.setAttribute('role', opts.type === 'error' ? 'alert' : 'status');
        $('#toast-icon').innerHTML = icon(opts.type === 'error' ? 'alert' : opts.type === 'info' ? 'info' : 'check');
        $('#toast-text').textContent = msg;
        if (opts.action) { b.hidden = false; b.textContent = opts.action.label; b.onclick = () => { hideToast(); opts.action.run(); }; } // hide first so a toast shown by run() stays visible
        else { b.hidden = true; b.onclick = null; }
        t.classList.add('is-on');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(hideToast, opts.action ? 6000 : opts.type === 'error' ? 5000 : 3200);
    }
    function hideToast() { $('#toast').classList.remove('is-on'); }

    // ---- Dialogs ----
    function openDialog(d) { if (!d.open) { d.classList.remove('is-closing'); d.showModal(); } }
    function closeDialog(d) {
        if (!d.open) return Promise.resolve();
        d.classList.add('is-closing');
        return new Promise((r) => setTimeout(() => { d.close(); d.classList.remove('is-closing'); r(); }, 190));
    }
    function wireDialogs() {
        $$('dialog').forEach((d) => {
            d.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(d); });
            d.addEventListener('click', (e) => { if (e.target === d) closeDialog(d); });
            $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => closeDialog(d)));
        });
    }
    const anyDialogOpen = () => $$('dialog').some((d) => d.open);
    function confirm(title, text, yes) {
        const d = $('#dlg-confirm');
        $('#cf-title').textContent = title;
        $('#cf-text').textContent = text;
        $('#cf-yes').textContent = yes || 'Đồng ý';
        openDialog(d);
        return new Promise((resolve) => {
            let settled = false;
            // resolve once the dialog is really closed, so the caller's focus changes are not undone by it
            const done = (v) => { if (settled) return; settled = true; $('#cf-yes').onclick = null; $('#cf-no').onclick = null; closeDialog(d).then(() => resolve(v)); };
            d.addEventListener('close', () => done(false), { once: true });
            $('#cf-yes').onclick = () => done(true);
            $('#cf-no').onclick = () => done(false);
            setTimeout(() => $('#cf-no').focus(), 30);
        });
    }

    window.UI = { esc, $, $$, icon, hydrate, stat, fact, empty, state, bars, cols, sizeCharts, choiceGroup, errorSummary, scrollBehavior, markField, setLoading, toast, hideToast, openDialog, closeDialog, wireDialogs, anyDialogOpen, confirm };
})();
