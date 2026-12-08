/* OFFLINE TRACKER — app controller: routing & navigation, timer, check-ins, log, summary, exports. */
(function () {
    'use strict';
    const OT = window.OT, UI = window.UI, fmt = OT.fmt;
    const { $, $$, esc, icon } = UI;
    document.documentElement.classList.remove('no-js');

    // ---------- state ----------
    let state = OT.load();
    const now = () => Date.now();
    const status = () => OT.status(state.challenge, now());
    // storage banner: "storage blocked" (static text in index.html) or "saved data unreadable"
    const banner = $('#storage-banner');
    const BLOCKED_TEXT = banner.textContent;
    let storageFailed = !OT.probe();
    function updateBanner() {
        const bad = OT.corruption();
        if (bad) {
            const text = bad.backupKey
                ? 'Không đọc được nhật ký đã lưu trước đó trên trình duyệt này. Bản gốc đã được sao lưu riêng và không bị ghi đè.'
                : 'Không đọc được nhật ký đã lưu và không sao lưu được bản gốc, nên trang tạm ngừng lưu để tránh ghi đè. Hãy tải bản gốc về trước.';
            banner.innerHTML = `<span>${esc(text)}</span> <button type="button" class="linklike" data-action="download-backup">Tải bản gốc</button>` +
                (bad.backupKey ? ' <button type="button" class="linklike" data-action="dismiss-banner">Ẩn thông báo</button>' : '');
            banner.classList.add('is-on');
            return;
        }
        banner.textContent = BLOCKED_TEXT;
        banner.classList.toggle('is-on', storageFailed);
    }
    function persist() {
        const ok = OT.save(state);
        storageFailed = !ok;
        updateBanner();
        document.dispatchEvent(new CustomEvent('ot:saved')); // js/account.js sends it to the account
        return ok;
    }
    updateBanner();

    // ---------- navigation: pages, breadcrumb, drawer ----------
    const PAGES = ['welcome', 'journey', 'log', 'summary', 'history'];
    const STEPS = 4; // the first four pages are the numbered steps; history stands apart
    const PAGE_NAME = { welcome: 'Bắt đầu', journey: 'Hành trình 24 giờ', log: 'Nhật ký trải nghiệm', summary: 'Tổng kết 24 giờ', history: 'Lịch sử hành trình' };
    let current = null;

    function route() {
        let p = (location.hash || '').replace('#', '');
        // An in-page anchor (#main from the skip link, #about, #rules…) is not a page:
        // keep the page that owns it instead of falling back to the default page.
        const target = !PAGES.includes(p) && p ? document.getElementById(p) : null;
        if (target) {
            const owner = target.closest('.page');
            if (owner) {
                pendingSection = owner === target ? null : p;
                p = owner.dataset.page;
                history.replaceState(null, '', '#' + p);
            } else if (current) {
                history.replaceState(null, '', '#' + current);
                if (target.id === 'main') focusMain();
                return;
            }
        }
        if (!PAGES.includes(p)) {
            const st = status();
            p = st === 'active' || st === 'scheduled' ? 'journey' : (st === 'done' && !state.challenge.summarySeen ? 'summary' : 'welcome');
            if (location.hash && location.hash !== '#') { /* unknown hash: keep URL tidy */ history.replaceState(null, '', '#' + p); }
        }
        show(p);
    }
    function show(p) {
        const changed = current !== p;
        current = p;
        $$('.page').forEach((el) => el.classList.toggle('is-active', el.dataset.page === p));
        $$('[data-nav]').forEach((el) => { if (el.dataset.nav === p) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
        // breadcrumb + step meter
        const idx = PAGES.indexOf(p);
        $('#crumb-current').textContent = PAGE_NAME[p];
        $('.stepmeter').hidden = idx >= STEPS;
        $('#step-label').textContent = `Bước ${idx + 1}/${STEPS}`;
        $$('.stepmeter__bars i').forEach((b, i) => b.classList.toggle('on', i <= idx));
        document.title = p === 'welcome' ? 'OFFLINE TRACKER – 24 giờ không mạng xã hội | Tạp chí OFFLINE' : `${PAGE_NAME[p]} · OFFLINE TRACKER`;
        if (p === 'summary' && status() === 'done' && !state.challenge.summarySeen) { state.challenge.summarySeen = true; persist(); }
        renderAll();
        if (changed) window.scrollTo({ top: 0, behavior: 'auto' });
        if (pendingSection) { const id = pendingSection; pendingSection = null; scrollToSection(id); }
        else if (changed && started) $('#main').focus({ preventScroll: true });
    }
    function go(p, section) {
        pendingSection = section || null;
        if (location.hash === '#' + p) { if (current !== p) show(p); else if (section) scrollToSection(section); }
        else location.hash = p;
    }
    let pendingSection = null, started = false;
    function focusMain() {
        const m = $('#main');
        m.focus({ preventScroll: true });
        m.scrollIntoView({ block: 'start' });
    }
    function scrollToSection(id) {
        // wait a frame so a closing drawer/overflow change doesn't cancel the scroll
        setTimeout(() => doScroll(id), 60);
    }
    function doScroll(id) {
        const el = document.getElementById(id); if (!el) return;
        el.scrollIntoView({ behavior: UI.scrollBehavior(), block: 'start' });
        const h = $('h1, h2, legend', el);
        if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
    }
    window.addEventListener('hashchange', route);

    // drawer
    const drawer = $('#drawer'), menuBtn = $('#menu-btn');
    let lastFocus = null;
    function openDrawer() {
        lastFocus = document.activeElement;
        drawer.classList.add('is-open'); drawer.setAttribute('aria-hidden', 'false'); menuBtn.setAttribute('aria-expanded', 'true');
        document.body.style.overflow = 'hidden';
        setTimeout(() => $('[data-drawer-close]', drawer).focus(), 50);
    }
    function closeDrawer() {
        if (!drawer.classList.contains('is-open')) return;
        drawer.classList.remove('is-open'); drawer.setAttribute('aria-hidden', 'true'); menuBtn.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
        if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
    }
    menuBtn.addEventListener('click', openDrawer);
    drawer.addEventListener('click', (e) => { if (e.target === drawer || e.target.closest('[data-drawer-close]') || e.target.closest('a, [data-action]')) closeDrawer(); });
    document.addEventListener('keydown', (e) => {
        if (!drawer.classList.contains('is-open')) return;
        if (e.key === 'Escape') { closeDrawer(); return; }
        if (e.key === 'Tab') { // keep focus inside the drawer
            const f = $$('a, button', drawer); const first = f[0], last = f[f.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    });

    // ---------- static parts built from components ----------
    function buildStatic() {
        const svg = $('#dial-svg');
        let s = '<circle cx="200" cy="200" r="188" fill="#EFF6FF"/>';
        for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2 - Math.PI / 2, major = i % 6 === 0, r1 = major ? 150 : 160, r2 = 176;
            s += `<line x1="${(200 + Math.cos(a) * r1).toFixed(1)}" y1="${(200 + Math.sin(a) * r1).toFixed(1)}" x2="${(200 + Math.cos(a) * r2).toFixed(1)}" y2="${(200 + Math.sin(a) * r2).toFixed(1)}" stroke="${major ? '#1E3A8A' : '#BFDBFE'}" stroke-width="${major ? 5 : 3}" stroke-linecap="round"/>`;
        }
        s += '<g class="dial__sweep"><line x1="200" y1="200" x2="200" y2="30" stroke="#2563EB" stroke-width="3" stroke-linecap="round"/><circle cx="200" cy="30" r="7" fill="#2563EB"/></g><circle cx="200" cy="200" r="118" fill="#FFFFFF"/>';
        ['0', '6', '12', '18'].forEach((t, i) => {
            const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
            s += `<text x="${(200 + Math.cos(a) * 134).toFixed(1)}" y="${(200 + Math.sin(a) * 134 + 5).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="700" fill="#2563EB" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif">${t}</text>`;
        });
        svg.innerHTML = s;

        $('#platform-chips').innerHTML = OT.PLATFORMS.map((o) => `<label class="chip"><input type="checkbox" name="platform" value="${o.v}" checked><span>${icon('check')}${o.l}</span></label>`).join('');
        $('#hardest-chips').innerHTML = OT.HARDEST.map((o) => `<label class="chip"><input type="radio" name="hardest" value="${o.v}" aria-required="true"><span>${icon('check')}${o.l}</span></label>`).join('');
        $('#alts').innerHTML = OT.ALTERNATIVES.map((a) => `<li class="alt">${icon(a.i)}<span>${a.l}</span></li>`).join('');
        $('#reflect-form').innerHTML = OT.REFLECTIONS.map((q, i) => `
            <div class="reflect"><span class="reflect__n" aria-hidden="true">${i + 1}</span><div>
                <label class="field__label" for="rf-${i + 1}">${i + 1}. ${q}</label>
                <textarea class="textarea" id="rf-${i + 1}" data-q="q${i + 1}" maxlength="3000" placeholder="Viết suy nghĩ của bạn..."></textarea>
            </div></div>`).join('');
        const opt = (list, all) => `<option value="">${all}</option>` + list.map((o) => `<option value="${o.v}">${o.l}</option>`).join('');
        $('#flt-app').innerHTML = opt(OT.APPS, 'Tất cả nền tảng');
        $('#flt-feel').innerHTML = opt(OT.FEELINGS, 'Tất cả cảm xúc');
        $('#flt-choice').innerHTML = opt(OT.CHOICES, 'Tất cả lựa chọn');
        $('#checkin-fields').innerHTML =
            `<div class="field" id="ci-ts-wrap" hidden><label class="field__label" for="ci-ts">Thời điểm ghi nhận</label><input class="input" type="datetime-local" id="ci-ts" aria-describedby="ci-ts-hint"><p class="field__hint" id="ci-ts-hint">Chỉnh lại nếu bạn ghi nhận muộn hơn thời điểm thực tế.</p><p class="field__error" id="ci-ts-error">${icon('alert')}<span id="ci-ts-error-text"></span></p></div>` +
            UI.choiceGroup({ name: 'app', legend: 'Câu 1. Bạn muốn mở ứng dụng nào?', options: OT.APPS }) +
            UI.choiceGroup({ name: 'context', legend: 'Câu 2. Điều gì đang xảy ra lúc đó?', options: OT.CONTEXTS }) +
            UI.choiceGroup({ name: 'feeling', legend: 'Câu 3. Bạn đang cảm thấy thế nào?', options: OT.FEELINGS }) +
            UI.choiceGroup({ name: 'choice', legend: 'Câu 4. Bạn đã lựa chọn điều gì?', options: OT.CHOICES, list: true }) +
            `<div class="field"><label class="field__label" for="ci-note">Câu 5. Ghi chú thêm <span class="opt">(không bắt buộc)</span></label>
                <textarea class="textarea" id="ci-note" maxlength="500" placeholder="Bạn có thể viết thêm một vài dòng về khoảnh khắc này..." aria-describedby="ci-count"></textarea>
                <p class="counter" id="ci-count" aria-live="polite">0/500</p></div>`;
        UI.hydrate(document);
    }

    // ---------- 01 welcome ----------
    function renderWelcome() {
        const st = status(), c = state.challenge;
        $('#setup-form').hidden = st !== 'none';
        $('#setup-locked').hidden = st === 'none';
        $('#resume').hidden = !(st === 'active' || st === 'scheduled');
        if (st === 'active') {
            $('#resume-title').textContent = 'Bạn đang có một hành trình đang diễn ra.';
            $('#locked-title').textContent = 'Hành trình 24 giờ của bạn đang diễn ra.';
            $('#locked-text').textContent = `Bắt đầu lúc ${fmt.dateTime(c.startAt)}, kết thúc lúc ${fmt.dateTime(c.endAt)}.`;
            $('#locked-go').textContent = 'Đi tới hành trình'; $('#locked-go').href = '#journey';
        } else if (st === 'scheduled') {
            $('#resume-title').textContent = 'Hành trình của bạn đã được hẹn giờ.';
            $('#resume-sub').textContent = `Bắt đầu lúc ${fmt.dateTime(c.startAt)}.`;
            $('#locked-title').textContent = 'Hành trình đã được hẹn giờ.';
            $('#locked-text').textContent = `Đồng hồ sẽ bắt đầu lúc ${fmt.dateTime(c.startAt)}.`;
            $('#locked-go').textContent = 'Đi tới hành trình'; $('#locked-go').href = '#journey';
        } else if (st === 'done') {
            $('#locked-title').textContent = 'Hành trình gần nhất đã khép lại.';
            $('#locked-text').textContent = 'Bạn có thể xem tổng kết, tải nhật ký, hoặc bắt đầu một hành trình mới.';
            $('#locked-go').textContent = 'Xem tổng kết'; $('#locked-go').href = '#summary';
        }
    }

    // ---------- 02 journey ----------
    function renderJourney() {
        const st = status(), c = state.challenge;
        $('#journey-none').hidden = st !== 'none';
        $('#journey-main').hidden = st === 'none';
        if (st === 'none') {
            $('#journey-none').innerHTML = UI.state({ icon: 'clock', title: 'Hành trình chưa bắt đầu', text: 'Chọn nền tảng muốn tạm dừng và bấm bắt đầu. Đồng hồ 24 giờ sẽ chạy ngay sau đó.', actions: `<a class="btn btn--lg" href="#welcome" data-section="setup">BẮT ĐẦU THỬ THÁCH</a>` });
            return;
        }
        $('#t-start').textContent = fmt.dateTime(c.startAt);
        $('#t-end').textContent = fmt.dateTime(OT.endOf(c));
        $('#t-platforms').textContent = c.platforms.map((p) => OT.label(OT.PLATFORMS, p)).join(', ');
        $('#scheduled-card').hidden = st !== 'scheduled';
        $('#done-card').hidden = st !== 'done';
        $('#checkin-band').hidden = st !== 'active';
        $('#end-early').hidden = st !== 'active';
        if (st === 'scheduled') $('#sched-at').textContent = fmt.dateTime(c.startAt);
        renderRecent();
    }

    function entry(e, opts = {}) {
        return `<li class="entry">
            <div class="entry__time">${fmt.time(e.ts)}${opts.showDay ? `<small>${fmt.date(e.ts).slice(0, 5)}</small>` : ''}</div>
            <button class="entry__body" type="button" data-view="${esc(e.id)}">
                <span class="sr-only">Check-in lúc ${fmt.time(e.ts)}: </span>
                <span class="entry__choice">${esc(OT.label(OT.CHOICES, e.choice))}</span>
                <span class="tags"><span class="tag tag--solid">${esc(OT.label(OT.APPS, e.app))}</span><span class="tag">${esc(OT.label(OT.CONTEXTS, e.context))}</span><span class="tag">${esc(OT.label(OT.FEELINGS, e.feeling))}</span></span>
                ${e.note ? `<span class="entry__note">${esc(e.note)}</span>` : ''}
            </button>
            <div class="entry__actions">
                <button class="icon-btn" type="button" data-edit="${esc(e.id)}" aria-label="Chỉnh sửa check-in lúc ${fmt.time(e.ts)}">${icon('pencil')}</button>
                <button class="icon-btn" type="button" data-del="${esc(e.id)}" aria-label="Xóa check-in lúc ${fmt.time(e.ts)}">${icon('trash')}</button>
            </div>
        </li>`;
    }

    function renderRecent() {
        const list = state.checkins.slice().sort((a, b) => b.ts - a.ts);
        const box = $('#recent');
        if (!list.length) {
            box.innerHTML = UI.empty({ icon: 'pen', title: 'Chưa có khoảnh khắc nào.', text: 'Khi bạn muốn mở mạng xã hội, hãy bấm “Ghi nhận một lần thôi thúc”.' });
            return;
        }
        const multiDay = new Set(list.map((e) => fmt.dayKey(e.ts))).size > 1;
        box.innerHTML = `<ul class="entries">${list.slice(0, 6).map((e) => entry(e, { showDay: multiDay })).join('')}</ul>` +
            (list.length > 6 ? `<p class="t-small t-muted mt-12">Đang hiển thị 6/${list.length} lần gần nhất. <a href="#log" data-section="timeline">Xem tất cả</a></p>` : '');
    }

    // live timer — always derived from saved timestamps
    let lastStatus = null;
    function tick() {
        const st = status(), c = state.challenge, t = now();
        $('#tab-live').hidden = st !== 'active';
        if (st !== lastStatus) {
            const prev = lastStatus; lastStatus = st;
            if (prev !== null) { renderAll(); if (prev === 'scheduled' && st === 'active') UI.toast('Hành trình 24 giờ đã bắt đầu.'); }
        }
        const chip = $('#timer-chip');
        if (st === 'active' || st === 'scheduled') {
            chip.classList.add('is-on');
            $('#timer-chip-time').textContent = fmt.clock(st === 'active' ? c.endAt - t : c.startAt - t);
            $('#drawer-journey-sub').textContent = st === 'active' ? `Còn ${fmt.clock(c.endAt - t)}` : `Bắt đầu lúc ${fmt.time(c.startAt)}`;
        } else { chip.classList.remove('is-on'); $('#drawer-journey-sub').textContent = st === 'done' ? 'Đã hoàn thành' : 'Đồng hồ và check-in nhanh'; }
        $('.site-header').classList.toggle('has-timer', chip.classList.contains('is-on'));
        if (st === 'none') return;

        const total = c.endAt - c.startAt;
        let elapsed, remain;
        if (st === 'scheduled') { elapsed = 0; remain = c.startAt - t; }
        else if (st === 'active') { elapsed = t - c.startAt; remain = c.endAt - t; }
        else { elapsed = OT.endOf(c) - c.startAt; remain = 0; }
        const pct = Math.max(0, Math.min(100, (elapsed / total) * 100));
        const parts = fmt.clock(remain).split(':');
        const cd = $('#countdown');
        const html = parts.join('<span class="colon" aria-hidden="true">:</span>');
        if (cd.innerHTML !== html) cd.innerHTML = html;
        cd.setAttribute('aria-label', `${st === 'scheduled' ? 'Còn tới lúc bắt đầu' : 'Thời gian còn lại'}: ${+parts[0]} giờ ${+parts[1]} phút`);
        $('#count-sub').textContent = st === 'scheduled' ? 'Còn lại tới lúc bắt đầu' : st === 'done' ? 'Đã hoàn thành' : 'Thời gian còn lại';
        const hour = Math.min(24, Math.floor(elapsed / 3600000) + 1);
        $('#hour-of').innerHTML = st === 'active' ? `Bạn đang ở giờ thứ <strong>${hour}</strong> / 24` : st === 'scheduled' ? 'Hành trình sắp bắt đầu' : 'Bạn đã đi hết hành trình';
        $('#bar-fill').style.width = pct.toFixed(3) + '%';
        $('#bar').setAttribute('aria-valuenow', String(Math.floor(pct)));
        $('#pct').textContent = `${Math.floor(pct)}% COMPLETED`;
        if (current === 'welcome' && st === 'active') $('#resume-sub').textContent = `Còn ${fmt.clock(remain)} · ${state.checkins.length} lần check-in.`;
        if (current === 'summary' && st === 'active') { const el = $('#summary-locked .t-lead'); if (el) el.textContent = `Trang này sẽ mở khi hành trình kết thúc, còn ${fmt.clock(remain)}.`; }

        if (st === 'done' && !c.summarySeen && !UI.anyDialogOpen()) {
            c.summarySeen = true; persist();
            UI.toast('Bạn đã đi hết 24 giờ. Cùng nhìn lại nhé.');
            go('summary');
        }
    }
    function loop() { tick(); setTimeout(loop, 1000 - (Date.now() % 1000) + 5); }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) flushReflection();
        else { reloadState(); renderAll(); }
    });
    window.addEventListener('pagehide', flushReflection);
    window.addEventListener('beforeunload', flushReflection);

    // ---------- 03 log ----------
    function renderLog() {
        const cs = state.checkins, st = status(), s = OT.stats(cs);
        $('#log-add').hidden = st !== 'active';
        if (!cs.length) {
            const action = st === 'none' ? `<a class="btn" href="#welcome" data-section="setup">Bắt đầu thử thách</a>` : st === 'active' ? `<button class="btn" type="button" data-action="open-checkin">${icon('plus')}Ghi nhận lần đầu</button>` : '';
            $('#log-stats').innerHTML = UI.empty({ title: 'Nhật ký của bạn đang chờ những ghi nhận đầu tiên.', text: st === 'active' ? 'Hãy check-in khi bạn muốn mở mạng xã hội.' : '', action });
            $('#log-charts').innerHTML = '';
        } else {
            $('#log-stats').innerHTML = `<div class="stats">
                ${UI.stat(s.total, 'Tổng số lần check-in', { primary: true })}
                ${UI.stat(fmt.list(s.topApp.labels), 'Nền tảng được nhắc đến nhiều nhất', { text: true })}
                ${UI.stat(fmt.list(s.topWindow.labels), 'Khung thời gian nhiều thôi thúc nhất', { text: true })}
                ${UI.stat(fmt.list(s.topFeeling.labels), 'Cảm xúc được ghi nhận nhiều nhất', { text: true })}
                ${UI.stat(s.notOpened, 'Lần lựa chọn không mở ứng dụng')}
                ${UI.stat(s.opened, 'Lần đã mở lại mạng xã hội')}
            </div>`;
            const win = {};
            cs.forEach((c) => { const w = Math.floor(new Date(c.ts).getHours() / 3); win[w] = (win[w] || 0) + 1; });
            $('#log-charts').innerHTML = `
                <div class="card is-wide"><h2 class="card__title">Số lần check-in theo khung giờ</h2>${UI.cols(OT.WINDOWS.map((w) => ({ n: win[w.v] || 0, label: w.l, title: w.long })), 'Biểu đồ số lần check-in theo khung 3 giờ: ' + OT.WINDOWS.map((w) => `${w.long} ${win[w.v] || 0} lần`).join(', '))}</div>
                <div class="card"><h2 class="card__title">Cảm xúc</h2>${UI.bars(OT.FEELINGS.map((o) => ({ label: o.l, n: s.topFeeling.counts[o.v] || 0 })))}</div>
                <div class="card"><h2 class="card__title">Nền tảng được nhắc đến</h2>${UI.bars(OT.APPS.map((o) => ({ label: o.l, n: s.topApp.counts[o.v] || 0 })))}</div>`;
            UI.sizeCharts($('#log-charts'));
        }
        renderTimeline();
    }

    function renderTimeline() {
        const daySel = $('#flt-day'), prev = daySel.value;
        const sorted = state.checkins.slice().sort((a, b) => a.ts - b.ts);
        const days = [...new Set(sorted.map((c) => fmt.dayKey(c.ts)))];
        daySel.innerHTML = '<option value="">Tất cả các ngày</option>' + days.map((d) => `<option value="${d}">${esc(fmt.dayLabel(sorted.find((c) => fmt.dayKey(c.ts) === d).ts))}</option>`).join('');
        if (days.includes(prev)) daySel.value = prev;
        const f = { day: daySel.value, app: $('#flt-app').value, feel: $('#flt-feel').value, choice: $('#flt-choice').value };
        const list = sorted.filter((c) => (!f.day || fmt.dayKey(c.ts) === f.day) && (!f.app || c.app === f.app) && (!f.feel || c.feeling === f.feel) && (!f.choice || c.choice === f.choice));
        const filtered = f.day || f.app || f.feel || f.choice;
        $('#filters').hidden = !sorted.length;
        $('#filter-count').textContent = sorted.length ? (filtered ? `Hiển thị ${list.length}/${sorted.length} lần check-in` : `${sorted.length} lần check-in, xếp theo thời gian`) : '';
        const box = $('#timeline-list');
        if (!sorted.length) { box.innerHTML = UI.empty({ title: 'Chưa có ghi nhận nào.' }); return; }
        if (!list.length) { box.innerHTML = UI.empty({ icon: 'list', title: 'Không có ghi nhận nào khớp bộ lọc.', text: 'Thử bỏ bớt điều kiện lọc.' }); return; }
        let html = '', last = '';
        for (const e of list) {
            const dk = fmt.dayKey(e.ts);
            if (dk !== last) { if (last) html += '</ul>'; html += `<h3 class="day-head">${esc(fmt.dayLabel(e.ts))}</h3><ul class="entries">`; last = dk; }
            html += entry(e);
        }
        box.innerHTML = html + '</ul>';
    }
    ['#flt-day', '#flt-app', '#flt-feel', '#flt-choice'].forEach((s) => $(s).addEventListener('change', renderTimeline));
    $('#filters').addEventListener('reset', () => setTimeout(renderTimeline, 0));
    $('#filters').addEventListener('submit', (e) => e.preventDefault());

    // ---------- 04 summary ----------
    function renderSummary() {
        const st = status(), c = state.challenge, done = st === 'done';
        $('#summary-locked').hidden = done;
        $('#summary-main').hidden = !done;
        if (!done) {
            $('#summary-locked').innerHTML = UI.state({
                icon: 'flag', title: 'Trang tổng kết đang chờ bạn',
                text: st === 'none' ? 'Bạn chưa có hành trình nào. Trang tổng kết xuất hiện sau khi hoàn thành 24 giờ.'
                    : st === 'scheduled' ? `Hành trình sẽ bắt đầu lúc ${fmt.dateTime(c.startAt)}. Trang này mở khi 24 giờ kết thúc.`
                        : `Trang này sẽ mở khi hành trình kết thúc, còn ${fmt.clock(c.endAt - now())}.`,
                actions: st === 'none' ? `<a class="btn btn--lg" href="#welcome" data-section="setup">Bắt đầu thử thách</a>` : `<a class="btn btn--lg" href="#journey">Quay lại hành trình</a><a class="btn btn--lg btn--secondary" href="#log">Xem nhật ký</a>`,
            });
            return;
        }
        const end = OT.endOf(c), dur = end - c.startAt, s = OT.stats(state.checkins);
        const early = OT.endedEarly(c);
        $('#sum-lead').textContent = early
            ? `Bạn vừa dành ${fmt.duration(dur)} để quan sát cách mình sử dụng mạng xã hội. Mỗi khoảng thời gian đều đáng được nhìn lại.`
            : 'Bạn vừa dành 24 giờ để quan sát cách mình sử dụng mạng xã hội.';
        $('#results').innerHTML =
            UI.fact('Thời điểm bắt đầu', fmt.dateTime(c.startAt), true) +
            UI.fact('Thời điểm kết thúc', fmt.dateTime(end), true) +
            UI.fact('Tổng thời gian thử thách', fmt.duration(dur), true) +
            UI.fact('Nền tảng được ghi nhận nhiều nhất', fmt.list(s.topApp.labels), true) +
            UI.fact('Tổng số lần check-in', s.total) +
            UI.fact('Lần lựa chọn không mở ứng dụng', s.notOpened) +
            UI.fact('Lần đã mở lại mạng xã hội', s.opened) +
            UI.fact('Bạn từng dự đoán khó nhất', c.hardest === 'other' ? (c.hardestOther || 'Khác') : OT.label(OT.HARDEST, c.hardest), true);
        $$('#reflect-form textarea').forEach((ta) => { if (document.activeElement !== ta) ta.value = state.reflection[ta.dataset.q] || ''; });
    }
    // Reflection answers are saved 400 ms after typing stops. Answers typed but not yet
    // saved are tracked in dirtyRefl so a reload of state (tab shown again, another tab
    // saved) keeps them, and they are written at once when the page is hidden or closed.
    // #reflect-saved shows the save state on screen only; screen readers hear it through
    // #reflect-live, once when leaving an answer (not every 400 ms while typing), or at once on failure.
    let reflTimer = null, savedUnannounced = false, failAnnounced = false;
    const dirtyRefl = new Set();
    function announceRefl(msg) {
        const live = $('#reflect-live');
        live.textContent = '';
        setTimeout(() => { live.textContent = msg; }, 50); // a changed text is announced even if equal to the last one
    }
    function flushReflection() {
        if (!reflTimer && !dirtyRefl.size) return;
        clearTimeout(reflTimer); reflTimer = null;
        const ok = persist();
        dirtyRefl.clear();
        $('#reflect-saved').textContent = ok ? `Đã lưu tự động lúc ${fmt.time(now())}` : 'Không lưu được vào bộ nhớ trình duyệt.';
        if (ok) { savedUnannounced = true; failAnnounced = false; }
        else if (!failAnnounced) { failAnnounced = true; savedUnannounced = false; announceRefl('Không lưu được câu trả lời vào bộ nhớ trình duyệt.'); }
    }
    function reloadState() {
        const cid = state.challenge && state.challenge.id;
        const keep = {};
        dirtyRefl.forEach((k) => { keep[k] = state.reflection[k]; });
        state = OT.load();
        if (!dirtyRefl.size) return;
        if (state.challenge && state.challenge.id === cid) { Object.assign(state.reflection, keep); flushReflection(); }
        else { clearTimeout(reflTimer); reflTimer = null; dirtyRefl.clear(); } // journey replaced elsewhere: drop stale answers
    }
    $('#reflect-form').addEventListener('input', (e) => {
        const ta = e.target.closest('textarea'); if (!ta) return;
        state.reflection[ta.dataset.q] = ta.value;
        dirtyRefl.add(ta.dataset.q);
        $('#reflect-saved').textContent = 'Đang lưu...';
        clearTimeout(reflTimer);
        reflTimer = setTimeout(flushReflection, 400);
    });
    $('#reflect-form').addEventListener('focusout', (e) => {
        if (!e.target.closest('textarea')) return;
        flushReflection();
        if (savedUnannounced) { savedUnannounced = false; announceRefl('Đã lưu câu trả lời.'); }
    });
    $('#reflect-form').addEventListener('submit', (e) => e.preventDefault());

    // ---------- 05 history ----------
    // One line of figures for a journey (current or past).
    function journeyFacts(j) {
        const c = j.challenge, s = OT.stats(j.checkins);
        return { c, s, end: OT.endOf(c), dur: OT.endOf(c) - c.startAt, early: OT.endedEarly(c) };
    }
    function histCard(j, opts) {
        const { c, s, dur, early } = journeyFacts(j);
        const badge = opts.badge || (early ? 'Kết thúc sớm' : 'Hoàn thành 24 giờ');
        const platforms = c.platforms.map((p) => OT.label(OT.PLATFORMS, p)).join(', ') || '—';
        const inner = `
            <span class="hist__top"><span class="hist__date">${esc(fmt.dayLabel(c.startAt))}, ${esc(String(new Date(c.startAt).getFullYear()))}</span><span class="tag ${opts.current ? 'tag--solid' : ''}">${esc(badge)}</span></span>
            <span class="hist__when">${esc(fmt.dateTime(c.startAt))} → ${esc(opts.status === 'scheduled' ? '…' : fmt.dateTime(OT.endOf(c)))}</span>
            <span class="hist__nums">
                <span><b>${esc(opts.status === 'scheduled' ? '—' : fmt.duration(opts.status === 'active' ? now() - c.startAt : dur))}</b>thời gian</span>
                <span><b>${s.total}</b>check-in</span>
                <span><b>${s.notOpened}</b>lần không mở</span>
            </span>
            <span class="hist__meta">Tạm dừng: ${esc(platforms)}</span>`;
        return opts.href
            ? `<li><a class="card hist" href="${opts.href}">${inner}</a></li>`
            : `<li><button class="card hist" type="button" data-hist="${esc(c.id)}"><span class="sr-only">Xem hành trình </span>${inner}</button></li>`;
    }
    function renderHistory() {
        const st = status(), hist = state.history;
        const all = (st === 'done' ? [state] : []).concat(hist);
        const box = $('#history-list');
        if (!all.length) {
            $('#history-stats').innerHTML = '';
        } else {
            let total = 0, ci = 0, notOpened = 0;
            all.forEach((j) => { const f = journeyFacts(j); total += f.dur; ci += f.s.total; notOpened += f.s.notOpened; });
            $('#history-stats').innerHTML = `<div class="stats stats--4">
                ${UI.stat(all.length, 'Hành trình đã hoàn thành', { primary: true })}
                ${UI.stat(fmt.duration(total), 'Tổng thời gian tạm rời mạng xã hội', { text: true })}
                ${UI.stat(ci, 'Tổng số lần check-in')}
                ${UI.stat(ci ? Math.round((notOpened / ci) * 100) + '%' : '—', 'Tỉ lệ lựa chọn không mở ứng dụng')}
            </div>`;
        }
        let items = '';
        if (st !== 'none') {
            const badge = st === 'active' ? 'Đang diễn ra' : st === 'scheduled' ? 'Đã hẹn giờ' : 'Gần nhất';
            items += histCard(state, { current: true, badge, status: st, href: st === 'done' ? '#summary' : '#journey' });
        }
        items += hist.map((j) => histCard(j, {})).join('');
        box.innerHTML = items
            ? `<ul class="hists">${items}</ul>`
            : UI.empty({ icon: 'history', title: 'Chưa có hành trình nào.', text: 'Khi bạn hoàn thành một hành trình 24 giờ, nó sẽ xuất hiện ở đây.', action: `<a class="btn" href="#welcome" data-section="setup">Bắt đầu thử thách</a>` });
    }

    let histId = null;
    function openHistory(id) {
        const j = state.history.find((h) => h.challenge.id === id);
        if (!j) { renderAll(); return; }
        histId = id;
        const { c, s, end, dur, early } = journeyFacts(j);
        $('#hs-title').textContent = `Hành trình ${fmt.date(c.startAt)}`;
        $('#hs-sub').textContent = `${fmt.dateTime(c.startAt)} → ${fmt.dateTime(end)} · ${early ? 'Kết thúc sớm' : 'Hoàn thành 24 giờ'}`;
        const refl = OT.REFLECTIONS.map((q, i) => ({ q, a: (j.reflection['q' + (i + 1)] || '').trim() })).filter((r) => r.a);
        const list = j.checkins.slice().sort((a, b) => a.ts - b.ts);
        $('#hs-body').innerHTML =
            `<div class="facts facts--2">` +
            UI.fact('Tổng thời gian', fmt.duration(dur), true) +
            UI.fact('Nền tảng nhắc đến nhiều nhất', fmt.list(s.topApp.labels), true) +
            UI.fact('Số lần check-in', s.total) +
            UI.fact('Lần không mở ứng dụng', s.notOpened) +
            `</div>` +
            `<h3 class="t-h3 mt-20 mb-8">Tự phản tư</h3>` +
            (refl.length ? `<dl class="detail">${refl.map((r) => `<div><dt>${esc(r.q)}</dt><dd>${esc(r.a)}</dd></div>`).join('')}</dl>` : `<p class="t-small t-muted">Bạn chưa viết phần tự phản tư cho hành trình này.</p>`) +
            `<h3 class="t-h3 mt-20 mb-8">Các lần check-in</h3>` +
            (list.length ? `<ul class="entries">${list.map((e) => `<li class="entry entry--ro">
                <div class="entry__time">${fmt.time(e.ts)}<small>${fmt.date(e.ts).slice(0, 5)}</small></div>
                <div><span class="entry__choice">${esc(OT.label(OT.CHOICES, e.choice))}</span>
                <span class="tags"><span class="tag tag--solid">${esc(OT.label(OT.APPS, e.app))}</span><span class="tag">${esc(OT.label(OT.CONTEXTS, e.context))}</span><span class="tag">${esc(OT.label(OT.FEELINGS, e.feeling))}</span></span>
                ${e.note ? `<span class="entry__note">${esc(e.note)}</span>` : ''}</div></li>`).join('')}</ul>` : `<p class="t-small t-muted">Không có check-in nào.</p>`);
        UI.openDialog($('#dlg-history'));
        $('#hs-body').scrollTop = 0;
    }
    $('#hs-pdf').addEventListener('click', (e) => exportPast('pdf', e.currentTarget));
    $('#hs-json').addEventListener('click', (e) => exportPast('json', e.currentTarget));
    $('#hs-delete').addEventListener('click', async () => {
        const id = histId;
        await UI.closeDialog($('#dlg-history'));
        const j = state.history.find((h) => h.challenge.id === id); if (!j) return;
        if (!await UI.confirm('Xóa hành trình này khỏi lịch sử?', `Hành trình bắt đầu lúc ${fmt.dateTime(j.challenge.startAt)}, cùng các check-in và phần tự phản tư, sẽ bị xóa khỏi thiết bị này.`, 'Xóa')) return;
        const idx = state.history.indexOf(j);
        if (idx < 0) return;
        OT.forget(state, id, now()); persist(); renderAll();
        const still = undoGuard();
        UI.toast('Đã xóa một hành trình khỏi lịch sử.', { action: { label: 'Hoàn tác', run: () => {
            if (!still()) { UI.toast('Không thể hoàn tác vì dữ liệu đã bị xóa hoặc tài khoản đã thay đổi.', { type: 'info' }); return; }
            if (!state.history.some((h) => h.challenge.id === id)) { OT.unforget(state, j, idx, now()); persist(); renderAll(); }
            UI.toast('Đã khôi phục hành trình.');
        } } });
    });

    // For "Hoàn tác": false once the data was deleted as a whole ("Xóa toàn bộ" here, in another
    // tab or on another device), the account was signed out or changed.
    function undoGuard() {
        const ep = OT.epoch(), wiped = state.wipedAt;
        return () => OT.epoch() === ep && state.wipedAt === wiped;
    }

    function renderAll() {
        renderWelcome(); renderJourney(); renderLog(); renderSummary(); renderHistory();
        document.body.classList.toggle('has-fab', current === 'journey' && status() === 'active');
        tick();
    }

    // ---------- setup form ----------
    $('#setup-form').addEventListener('change', (e) => {
        if (e.target.name === 'startMode') {
            const later = e.target.value === 'later';
            $('#start-at-wrap').hidden = !later;
            if (later && !$('#start-at').value) $('#start-at').value = fmt.localInput(now() + 3600000);
            $('#start-at').min = fmt.localInput(now());
        }
        if (e.target.name === 'hardest') $('#hardest-other-wrap').hidden = e.target.value !== 'other';
        const fs = e.target.closest('.field'); if (fs) UI.markField(fs, false);
        if (!$('#setup-errors').hidden) validateSetup(false);
    });
    // a journey may be scheduled up to 7 days ahead, however long a journey lasts (DAY_MS)
    const MAX_SCHEDULE_MS = 7 * 24 * 60 * 60 * 1000;
    function validateSetup(showSummary) {
        const f = $('#setup-form');
        const platforms = $$('input[name="platform"]:checked', f).map((i) => i.value);
        const mode = ($('input[name="startMode"]:checked', f) || {}).value || 'now';
        const hardest = ($('input[name="hardest"]:checked', f) || {}).value || '';
        const errors = [];
        let startAt = now();
        if (!platforms.length) errors.push({ id: 'f-platforms', label: 'Chọn ít nhất một nền tảng muốn tạm dừng.' });
        if (mode === 'later') {
            const ts = $('#start-at').value ? new Date($('#start-at').value).getTime() : NaN;
            if (!Number.isFinite(ts) || ts <= now() || ts > now() + MAX_SCHEDULE_MS) errors.push({ id: 'f-start', label: 'Chọn thời điểm bắt đầu trong tương lai (tối đa 7 ngày tới).' });
            else startAt = ts;
        }
        if (!hardest) errors.push({ id: 'f-hardest', label: 'Chọn điều bạn nghĩ sẽ khó nhất.' });
        ['f-platforms', 'f-start', 'f-hardest'].forEach((id) => UI.markField($('#' + id), errors.some((e) => e.id === id)));
        $('#start-at').toggleAttribute('aria-invalid', errors.some((e) => e.id === 'f-start'));
        UI.errorSummary($('#setup-errors'), errors, errors.length ? `Còn ${errors.length} mục cần hoàn thành trước khi bắt đầu` : '');
        if (errors.length && showSummary) { $('#setup-errors').scrollIntoView({ block: 'center', behavior: UI.scrollBehavior() }); $('#setup-errors').focus({ preventScroll: true }); }
        return { ok: !errors.length, platforms, mode, hardest, startAt };
    }
    $('#setup-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = validateSetup(true);
        if (!v.ok) return;
        state = OT.archive(state, now()); // keeps history (there is no current journey here)
        state.challenge = {
            id: OT.uid(), platforms: v.platforms, hardest: v.hardest,
            hardestOther: v.hardest === 'other' ? $('#hardest-other').value.trim().slice(0, 120) : '',
            startAt: v.startAt, endAt: v.startAt + OT.DAY_MS, endedAt: null, createdAt: now(), summarySeen: false,
        };
        if (!persist()) UI.toast('Không lưu được vào trình duyệt. Hành trình chỉ giữ trong lúc trang còn mở.', { type: 'error' });
        else UI.toast(v.mode === 'later' ? `Đã hẹn giờ bắt đầu lúc ${fmt.dateTime(v.startAt)}.` : 'Hành trình 24 giờ đã bắt đầu. Chúc bạn một ngày nhẹ nhàng.');
        lastStatus = null;
        go('journey');
    });

    // ---------- check-in sheet ----------
    let editingId = null;
    const GROUPS = ['app', 'context', 'feeling', 'choice'];
    function updateCiProgress() {
        const n = GROUPS.filter((k) => $(`#checkin-form input[name="${k}"]:checked`)).length;
        $('#ci-progress').style.width = (n / 4) * 100 + '%';
        $('#ci-submit').textContent = editingId ? 'LƯU THAY ĐỔI' : n === 4 ? 'LƯU CHECK-IN' : `LƯU CHECK-IN (${n}/4)`;
    }
    // A check-in's time may only be moved inside the journey: from its start (to the minute,
    // as datetime-local has no seconds) until it ended, or until now if it is still running.
    function tsBounds() {
        const c = state.challenge;
        return { lo: Math.floor(c.startAt / 60000) * 60000, hi: Math.min(OT.endOf(c), now()) };
    }
    let saving = false, editingOrigInput = '';
    let formCid = null; // the journey the open sheet belongs to: its check-in is never saved into another one
    function openCheckin(id) {
        if (saving) return; // the sheet is still closing after a save
        const st = status();
        if (!id && st !== 'active') {
            if (st === 'none') { UI.toast('Hãy bắt đầu hành trình trước khi check-in.', { type: 'info' }); go('welcome', 'setup'); }
            else UI.toast(st === 'scheduled' ? 'Hành trình chưa bắt đầu.' : 'Hành trình đã kết thúc.', { type: 'info' });
            return;
        }
        const e = id ? state.checkins.find((x) => x.id === id) : null;
        if (id && (!e || !state.challenge)) { UI.toast('Bản ghi này không còn trong nhật ký.', { type: 'info' }); renderAll(); return; }
        const f = $('#checkin-form');
        f.reset();
        $$('.field', f).forEach((fs) => UI.markField(fs, false));
        UI.errorSummary($('#ci-errors'), []);
        editingId = e ? id : null;
        formCid = state.challenge && state.challenge.id;
        $('#ci-title').textContent = e ? 'Chỉnh sửa check-in' : 'Ghi nhận một lần thôi thúc';
        $('#ci-sub').textContent = e ? `Ghi lúc ${fmt.dateTime(e.ts)}` : `Thời điểm: ${fmt.dateTime(now())} (tự động lưu)`;
        $('#ci-ts-wrap').hidden = !e;
        if (e) {
            // compare values directly: no stored string is ever placed inside a CSS selector
            GROUPS.forEach((k) => { const r = $$(`input[name="${k}"]`, f).find((i) => i.value === e[k]); if (r) r.checked = true; });
            $('#ci-note').value = e.note || '';
            const { lo, hi } = tsBounds();
            $('#ci-ts').value = editingOrigInput = fmt.localInput(e.ts);
            $('#ci-ts').min = fmt.localInput(lo);
            $('#ci-ts').max = fmt.localInput(hi);
        }
        $('#ci-count').textContent = `${$('#ci-note').value.length}/500`;
        updateCiProgress();
        UI.openDialog($('#dlg-checkin'));
        $('#checkin-body').scrollTop = 0;
    }
    $('#checkin-form').addEventListener('change', (e) => {
        const fs = e.target.closest('.field'); if (fs) UI.markField(fs, false);
        updateCiProgress();
        if (!$('#ci-errors').hidden) validateCheckin();
    });
    $('#checkin-form').addEventListener('input', (e) => { if (e.target.id === 'ci-note') $('#ci-count').textContent = `${e.target.value.length}/500`; });
    function validateCheckin() {
        const f = $('#checkin-form'), vals = {}, errors = [];
        const names = { app: 'Câu 1: chọn ứng dụng bạn muốn mở.', context: 'Câu 2: chọn điều đang xảy ra.', feeling: 'Câu 3: chọn cảm xúc của bạn.', choice: 'Câu 4: chọn điều bạn đã làm.' };
        GROUPS.forEach((k) => {
            const r = $(`input[name="${k}"]:checked`, f);
            UI.markField($(`#g-${k}`), !r);
            if (r) vals[k] = r.value; else errors.push({ id: `g-${k}`, label: names[k] });
        });
        // edited time: checked only when the user changed it, so older entries can still be edited
        let ts = null, tsErr = '';
        const raw = $('#ci-ts').value;
        if (editingId && raw !== editingOrigInput) {
            const t = new Date(raw).getTime();
            if (!state.challenge) tsErr = 'Không còn hành trình để đối chiếu thời điểm.';
            else if (!Number.isFinite(t)) tsErr = 'Nhập thời điểm ghi nhận hợp lệ.';
            else {
                const { lo, hi } = tsBounds();
                if (t < lo || t > hi) tsErr = `Chọn thời điểm trong hành trình: từ ${fmt.dateTime(lo)} đến ${fmt.dateTime(hi)}.`;
                else ts = t;
            }
        }
        $('#ci-ts-error-text').textContent = tsErr;
        UI.markField($('#ci-ts-wrap'), !!tsErr);
        if (tsErr) errors.unshift({ id: 'ci-ts-wrap', label: tsErr });
        UI.errorSummary($('#ci-errors'), errors, errors.length ? `Còn ${errors.length} mục cần sửa` : '');
        return { ok: !errors.length, vals, ts, errors };
    }
    $('#checkin-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (saving) return; // double click / double Enter while the sheet is closing
        const v = validateCheckin();
        if (!v.ok) { $('#checkin-body').scrollTop = 0; $('#ci-errors').focus({ preventScroll: true }); return; }
        const dlg = $('#dlg-checkin'), btn = $('#ci-submit');
        saving = true; btn.disabled = true;
        try {
            const moved = !state.challenge || state.challenge.id !== formCid;
            const st = moved ? 'none' : status();
            if (!editingId && st !== 'active') {
                // the journey ended (or was removed in another tab) while the sheet was open
                const closing = UI.closeDialog(dlg);
                if (st === 'done' && !state.challenge.summarySeen) {
                    // do the end-of-journey hand-off here, so tick() does not replace this message with its own toast
                    state.challenge.summarySeen = true; persist();
                    UI.toast('Hành trình đã kết thúc nên lần ghi nhận này không được lưu. Cùng nhìn lại 24 giờ của bạn nhé.', { type: 'info' });
                    go('summary');
                } else {
                    renderAll();
                    UI.toast(st === 'done' ? 'Hành trình đã kết thúc nên lần ghi nhận này không được lưu.'
                        : moved && state.challenge ? 'Hành trình đã thay đổi (có thể ở tab hoặc thiết bị khác) nên lần ghi nhận này không được lưu.'
                            : 'Hiện không có hành trình nào đang diễn ra nên lần ghi nhận này không được lưu.', { type: 'info' });
                }
                await closing;
                return;
            }
            const note = $('#ci-note').value.trim().slice(0, 500);
            const wasEditing = !!editingId, editedId = editingId;
            if (wasEditing) {
                const it = moved ? null : state.checkins.find((x) => x.id === editingId);
                if (!it) {
                    const closing = UI.closeDialog(dlg); renderAll();
                    UI.toast('Bản ghi này không còn trong nhật ký (có thể đã bị xóa ở tab khác).', { type: 'error' });
                    await closing;
                    return;
                }
                Object.assign(it, v.vals, { note, updatedAt: now() });
                if (v.ts != null) it.ts = v.ts;
            } else {
                state.checkins.push({ id: OT.uid(), ts: now(), ...v.vals, note, createdAt: now(), updatedAt: null });
            }
            const ok = persist();
            const closing = UI.closeDialog(dlg);
            renderAll();
            if (!ok) UI.toast('Đã ghi nhận nhưng trình duyệt không cho lưu lâu dài.', { type: 'error' });
            else UI.toast(wasEditing ? 'Đã cập nhật check-in.' : 'Đã ghi lại một khoảnh khắc trong hành trình của bạn.');
            await closing;
            if (wasEditing) focusEntry(editedId);
        } finally {
            saving = false; btn.disabled = false;
        }
    });

    // ---------- focus after a list change ----------
    // Editing, deleting or restoring a check-in re-renders the lists, which removes the button
    // that had focus (and the one a closing dialog would return focus to); focus then falls back
    // to <body>. Put it back on the same row, else its neighbour, else the list heading.
    const rowButton = (page, id) => (id ? $$('[data-view]', page).find((b) => b.dataset.view === id) : null);
    function focusEntry(id, neighbour, force) {
        const page = $('.page.is-active');
        if (!page || UI.anyDialogOpen()) return;
        const a = document.activeElement;
        // focus is still somewhere sensible (a dialog that closed after its opener was removed
        // can leave focus on its own, now hidden, close button)
        if (!force && a && a !== document.body && a.isConnected && !a.closest('dialog')) return;
        let t = rowButton(page, id) || rowButton(page, neighbour);
        if (!t) {
            t = $('#recent-title, #timeline-title', page);
            if (t) t.setAttribute('tabindex', '-1');
        }
        if (t) t.focus();
    }
    // The row shown after (else before) this one in the current page, to take focus if it goes.
    function neighbourOf(id) {
        const page = $('.page.is-active'); if (!page) return null;
        const ids = $$('[data-view]', page).map((b) => b.dataset.view);
        const i = ids.indexOf(id);
        return i < 0 ? null : ids[i + 1] || ids[i - 1] || null;
    }

    // ---------- detail / delete ----------
    let detailId = null;
    function openDetail(id) {
        const e = state.checkins.find((x) => x.id === id); if (!e) return;
        detailId = id;
        $('#dt-sub').textContent = `${fmt.dayLabel(e.ts)} · ${fmt.time(e.ts)}`;
        const row = (k, v) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`;
        $('#dt-list').innerHTML = row('Ứng dụng muốn mở', OT.label(OT.APPS, e.app)) + row('Điều đang xảy ra', OT.label(OT.CONTEXTS, e.context)) +
            row('Cảm xúc', OT.label(OT.FEELINGS, e.feeling)) + row('Lựa chọn của bạn', OT.label(OT.CHOICES, e.choice)) +
            row('Ghi chú', e.note || '—') + row('Mã bản ghi', e.id.slice(0, 8)) + (e.updatedAt ? row('Chỉnh sửa lần cuối', fmt.dateTime(e.updatedAt)) : '');
        UI.openDialog($('#dlg-detail'));
    }
    $('#dt-edit').addEventListener('click', async () => { const id = detailId; await UI.closeDialog($('#dlg-detail')); openCheckin(id); });
    $('#dt-delete').addEventListener('click', async () => { const id = detailId; await UI.closeDialog($('#dlg-detail')); removeEntry(id); });
    async function removeEntry(id) {
        const e0 = state.checkins.find((x) => x.id === id); if (!e0) return;
        const cid = state.challenge && state.challenge.id;
        if (!await UI.confirm('Xóa check-in này?', `Bản ghi lúc ${fmt.dateTime(e0.ts)} sẽ bị xóa khỏi nhật ký.`, 'Xóa')) return;
        // another tab or device may have changed the journal while the dialog was open:
        // look the entry up again by id, in the same journey
        const idx = state.challenge && state.challenge.id === cid ? state.checkins.findIndex((x) => x.id === id) : -1;
        if (idx < 0) { renderAll(); UI.toast('Bản ghi này không còn trong nhật ký (có thể đã bị xóa ở tab khác).', { type: 'info' }); return; }
        const e = state.checkins[idx];
        const next = neighbourOf(id);
        state.checkins.splice(idx, 1); OT.markDeleted(state, id, now()); persist(); renderAll();
        focusEntry(null, next);
        const still = undoGuard();
        UI.toast('Đã xóa một bản ghi.', { action: { label: 'Hoàn tác', run: () => {
            // only restore into the same journey (not one started or wiped in the meantime)
            if (!still()) { UI.toast('Không thể hoàn tác vì dữ liệu đã bị xóa hoặc tài khoản đã thay đổi.', { type: 'info' }); return; }
            if (!state.challenge || state.challenge.id !== cid) { UI.toast('Không thể hoàn tác vì hành trình đã thay đổi.', { type: 'info' }); return; }
            if (!state.checkins.some((x) => x.id === e.id)) { state.checkins.splice(Math.min(idx, state.checkins.length), 0, e); OT.markRestored(state, e.id, now()); persist(); renderAll(); }
            focusEntry(e.id, null, true); // the toast button that had focus is being hidden
            UI.toast('Đã khôi phục bản ghi.');
        } } });
    }

    // ---------- exports ----------
    let busy = false;
    async function doExport(kind, btn) {
        if (busy) return;
        // the JSON backup also holds history, so it only needs something to back up
        const has = state.challenge || (kind === 'json' && state.history.length);
        if (!has) { UI.toast('Chưa có hành trình nào để xuất.', { type: 'info' }); return; }
        busy = true;
        UI.setLoading(btn, true, kind === 'png' ? 'Đang tạo ảnh...' : kind === 'pdf' ? 'Đang tạo PDF...' : 'Đang chuẩn bị...');
        const stamp = fmt.dayKey(state.challenge ? state.challenge.startAt : now());
        try {
            if (kind === 'json') await saveFile(`offline-tracker-${stamp}.json`, OT.exporter.journalJSON(state), 'dữ liệu JSON');
            else if (kind === 'pdf') await saveFile(`offline-tracker-nhat-ky-${stamp}.pdf`, await OT.exporter.journalPDF(state), 'nhật ký PDF');
            else if (kind === 'png') {
                const blob = await OT.exporter.summaryPNG(state);
                releasePreview();
                const img = $('#pv-img');
                img.src = img.dataset.url = URL.createObjectURL(blob);
                $('#pv-save').onclick = async (ev) => {
                    const b = ev.currentTarget;
                    UI.setLoading(b, true, 'Đang lưu...');
                    try { await saveFile(`offline-tracker-tong-ket-${stamp}.png`, blob, 'ảnh tổng kết'); } finally { UI.setLoading(b, false); }
                };
                UI.openDialog($('#dlg-preview'));
            }
        } catch (err) {
            console.error(err);
            UI.toast('Không tạo được file. Hãy thử lại.', { type: 'error' });
        } finally { busy = false; UI.setLoading(btn, false); }
    }
    async function exportPast(kind, btn) {
        const j = state.history.find((h) => h.challenge.id === histId);
        if (busy || !j) return;
        busy = true;
        UI.setLoading(btn, true, kind === 'pdf' ? 'Đang tạo...' : 'Đang chuẩn bị...');
        const stamp = fmt.dayKey(j.challenge.startAt);
        try {
            if (kind === 'pdf') await saveFile(`offline-tracker-nhat-ky-${stamp}.pdf`, await OT.exporter.journalPDF(j), 'nhật ký PDF');
            else await saveFile(`offline-tracker-${stamp}.json`, OT.exporter.journalJSON(j), 'dữ liệu JSON');
        } catch (err) {
            console.error(err);
            UI.toast('Không tạo được file. Hãy thử lại.', { type: 'error' });
        } finally { busy = false; UI.setLoading(btn, false); }
    }
    // Hands a file to the browser and tells the user what actually happened.
    async function saveFile(filename, blob, what) {
        const res = await OT.exporter.deliver(filename, blob);
        if (res === 'started') UI.toast(`Đang tải xuống ${what}.`);
        else if (res === 'shared') UI.toast(`Đã lưu hoặc chia sẻ ${what}.`);
        else if (res === 'declined') UI.toast(`Bạn đã hủy, ${what} chưa được lưu.`, { type: 'info' });
        // iOS only opens the share sheet straight after a tap: offer a button for a fresh tap
        else if (res === 'needs-gesture') UI.toast(`${what[0].toUpperCase() + what.slice(1)} đã sẵn sàng.`, { type: 'info', action: { label: 'Lưu file', run: () => saveFile(filename, blob, what) } });
        else UI.toast('Trình duyệt chặn tải xuống. Hãy thử trình duyệt khác.', { type: 'error' });
    }
    // The preview image holds an object URL (and the save button a reference to the PNG):
    // release both when the preview closes, not only when the next image is made.
    function releasePreview() {
        const img = $('#pv-img');
        if (img.dataset.url) { URL.revokeObjectURL(img.dataset.url); delete img.dataset.url; }
        img.removeAttribute('src');
        $('#pv-save').onclick = null;
    }
    $('#dlg-preview').addEventListener('close', releasePreview);

    // ---------- global click handling ----------
    document.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-skip],[data-action],[data-section],[data-view],[data-edit],[data-del],[data-hist]');
        if (!t) return;
        if (t.hasAttribute('data-skip')) { e.preventDefault(); focusMain(); return; }
        if (t.dataset.section) {
            e.preventDefault();
            const page = (t.getAttribute('href') || '#' + current).replace('#', '');
            go(PAGES.includes(page) ? page : current, t.dataset.section);
            return;
        }
        if (t.dataset.hist) return openHistory(t.dataset.hist);
        if (t.dataset.view) return openDetail(t.dataset.view);
        if (t.dataset.edit) return openCheckin(t.dataset.edit);
        if (t.dataset.del) return removeEntry(t.dataset.del);
        const a = t.dataset.action;
        if (a === 'open-checkin') openCheckin();
        else if (a === 'start-now') {
            // the button may be stale: the journey may have started, ended or been replaced in another tab
            const c = state.challenge;
            if (!c || status() !== 'scheduled') { renderAll(); return; }
            c.startAt = now(); c.endAt = c.startAt + OT.DAY_MS; persist(); renderAll(); UI.toast('Hành trình 24 giờ đã bắt đầu.');
        } else if (a === 'end-early') {
            if (status() !== 'active') { renderAll(); return; }
            const cid = state.challenge.id;
            if (!await UI.confirm('Kết thúc hành trình sớm?', 'Không sao cả, mọi trải nghiệm đều đáng được nhìn lại. Nhật ký và thời gian bạn đã đi qua vẫn được giữ để tổng kết.', 'Kết thúc và tổng kết')) return;
            // while the dialog was open the 24 hours may have run out, or another tab may have
            // removed or replaced the journey: then there is nothing to end early
            if (status() !== 'active' || state.challenge.id !== cid) { renderAll(); return; }
            state.challenge.endedAt = now(); state.challenge.summarySeen = true; persist(); go('summary');
        } else if (a === 'new-journey') {
            const st0 = status();
            const text = st0 === 'active' ? 'Hành trình đang diễn ra sẽ kết thúc ngay bây giờ. Nó được cất vào Lịch sử cùng các check-in và phần tự phản tư.'
                : st0 === 'scheduled' ? 'Lịch hẹn hiện tại sẽ bị hủy (hành trình chưa bắt đầu nên không có gì để lưu vào Lịch sử).'
                    : 'Hành trình vừa rồi được cất vào Lịch sử cùng các check-in và phần tự phản tư. Bạn có thể xem lại bất cứ lúc nào.';
            if (!await UI.confirm('Bắt đầu hành trình mới?', text, 'Bắt đầu hành trình mới')) return;
            flushReflection();
            state = OT.archive(state, now()); persist(); lastStatus = null; resetSetupForm();
            go('welcome', 'setup'); UI.toast(st0 === 'scheduled' ? 'Sẵn sàng cho một hành trình mới.' : 'Đã lưu hành trình vào Lịch sử. Sẵn sàng cho hành trình mới.');
        } else if (a === 'wipe') {
            const synced = document.documentElement.classList.contains('signed-in');
            if (!await UI.confirm('Xóa toàn bộ dữ liệu?', synced
                ? 'Mọi hành trình, lịch sử, check-in và câu trả lời phản tư sẽ bị xóa vĩnh viễn, cả trên thiết bị này lẫn trên tài khoản của bạn. Không thể hoàn tác.'
                : 'Mọi hành trình, lịch sử, check-in và câu trả lời phản tư lưu trên trình duyệt này sẽ bị xóa vĩnh viễn. Không thể hoàn tác.', 'Xóa toàn bộ')) return;
            OT.wipe(); state = OT.blank(); lastStatus = null; resetSetupForm();
            // Signed in: save the empty state with the time of the wipe, so the account copy is
            // emptied, other devices take it as newer, and signing in again cannot bring old data back.
            if (synced) { state.wipedAt = now(); persist(); } else updateBanner();
            go('welcome'); UI.toast('Đã xóa toàn bộ dữ liệu trên thiết bị này.');
        } else if (a === 'download-backup') {
            const raw = OT.backup();
            if (!raw) { UI.toast('Không tìm thấy bản gốc để tải.', { type: 'error' }); return; }
            await saveFile(`offline-tracker-ban-goc-${fmt.dayKey(now())}.txt`, new Blob([raw], { type: 'text/plain' }), 'bản gốc');
        } else if (a === 'dismiss-banner') {
            OT.dismissCorruption(); updateBanner();
        } else if (a === 'export-pdf') doExport('pdf', t);
        else if (a === 'export-png') doExport('png', t);
        else if (a === 'export-json') doExport('json', t);
    });
    function resetSetupForm() {
        const f = $('#setup-form'); f.reset();
        $('#start-at-wrap').hidden = true; $('#hardest-other-wrap').hidden = true;
        $$('.field', f).forEach((fs) => UI.markField(fs, false));
        UI.errorSummary($('#setup-errors'), []);
    }

    window.addEventListener('storage', (e) => { if (e.key === OT.KEY) { reloadState(); lastStatus = null; renderAll(); } });
    // js/account.js replaced the data (signed in, newer copy from another device, signed out)
    document.addEventListener('ot:external', () => { reloadState(); lastStatus = null; renderAll(); });

    function reveal() {
        const els = $$('.reveal');
        if (!('IntersectionObserver' in window)) { document.documentElement.classList.add('no-io'); return; }
        const io = new IntersectionObserver((en) => en.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('is-in'); io.unobserve(x.target); } }), { threshold: 0.1 });
        els.forEach((el, i) => { el.style.transitionDelay = (i % 4) * 60 + 'ms'; io.observe(el); });
    }
    function registerSW() {
        try {
            const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
            if ('serviceWorker' in navigator && secure) navigator.serviceWorker.register('sw.js').catch(() => {});
        } catch (e) { /* sandboxed frame */ }
    }

    // hide the floating button while the in-page check-in button is on screen (no duplicate CTAs)
    function watchCta() {
        const btn = $('#checkin-band .btn');
        if (!btn || !('IntersectionObserver' in window)) return;
        new IntersectionObserver((en) => document.body.classList.toggle('fab-hold', en[0].isIntersecting), { threshold: 0.4 }).observe(btn);
    }

    // ---------- boot ----------
    UI.wireDialogs();
    buildStatic();
    reveal();
    route();
    started = true;
    loop();
    registerSW();
    watchCta();
})();
