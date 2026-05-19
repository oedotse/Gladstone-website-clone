/**
 * script.js — Gladstone Deklu Personal Website
 * All Storage calls go to the backend API.
 * Update API_BASE and INTERNAL_API_KEY to match your server.
 */

document.addEventListener('DOMContentLoaded', () => {

    // ─────────────────────────────────────────────
    // CONSTANTS — update these when deploying
    // ─────────────────────────────────────────────
    const API_BASE        = 'http://192.168.1.92';   // ← your server IP or domain
    const BASE_URL        = 'http://192.168.1.92';   // ← same
    // INTERNAL_API_KEY: paste the value from your .env here
    // Generate one: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
    const INTERNAL_API_KEY = '3ff9b43877dbd1f555a06d1bd662b090f34aa0d59a0db86641faf788fe70751b';  // ← fill this in after generating it

    const SESSION_KEY        = 'adminToken';
    const MAX_LOGIN_ATTEMPTS = 5;
    const LOCKOUT_MS         = 15 * 60 * 1000;

    // Anonymous visitor session ID — resets each browser session
    const VISITOR_SESSION = (() => {
        let s = sessionStorage.getItem('vsid');
        if (!s) { s = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('vsid', s); }
        return s;
    })();

    // ─────────────────────────────────────────────
    // STORAGE MODULE — all calls go to the backend API
    // ─────────────────────────────────────────────
    const Storage = {
        _adminToken() { return localStorage.getItem(SESSION_KEY) || ''; },

        _headers(extra) {
            const h = { 'Content-Type': 'application/json' };
            const t = this._adminToken();
            if (t) h['x-admin-token'] = t;
            return Object.assign(h, extra);
        },

        async _get(path) {
            const r = await fetch(API_BASE + path, { headers: this._headers() });
            if (!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); throw new Error(e.error || r.statusText); }
            return r.json();
        },
        async _post(path, body) {
            const r = await fetch(API_BASE + path, { method:'POST', headers: this._headers(), body: JSON.stringify(body) });
            if (!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); throw new Error(e.error || r.statusText); }
            return r.json();
        },
        async _put(path, body) {
            const r = await fetch(API_BASE + path, { method:'PUT', headers: this._headers(), body: JSON.stringify(body) });
            if (!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); throw new Error(e.error || r.statusText); }
            return r.json();
        },
        async _patch(path, body) {
            const r = await fetch(API_BASE + path, { method:'PATCH', headers: this._headers(), body: JSON.stringify(body||{}) });
            if (!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); throw new Error(e.error || r.statusText); }
            return r.json();
        },
        async _delete(path) {
            const r = await fetch(API_BASE + path, { method:'DELETE', headers: this._headers() });
            if (!r.ok) { const e = await r.json().catch(()=>({error:r.statusText})); throw new Error(e.error || r.statusText); }
            return r.json();
        },

        // ── Posts ──
        getPosts()          { return this._get('/api/posts'); },
        getAllPosts()        { return this._get('/api/posts/all'); },
        getPost(id)         { return this._get('/api/posts/' + id); },
        createPost(data)    { return this._post('/api/posts', data); },
        updatePost(id,data) { return this._put('/api/posts/' + id, data); },
        deletePost(id)      { return this._delete('/api/posts/' + id); },

        // ── Site info ──
        getSiteInfo()       { return this._get('/api/siteinfo'); },
        saveSiteInfo(info)  { return this._put('/api/siteinfo', info); },

        // ── Subscribers ──
        getSubscribers()    { return this._get('/api/subscribers'); },
        addSubscriber(email){ return this._post('/api/subscribers', { email }); },
        confirmSubscriber(token){ return this._get('/api/subscribers/confirm?token=' + encodeURIComponent(token)); },
        unsubscribe(token)  { return this._get('/api/subscribers/unsubscribe?token=' + encodeURIComponent(token)); },
        deleteSubscriber(id){ return this._delete('/api/subscribers/' + id); },

        // ── Messages ──
        getMessages()       { return this._get('/api/messages'); },
        markRead(id)        { return this._patch('/api/messages/' + id + '/read'); },
        deleteMessage(id)   { return this._delete('/api/messages/' + id); },

        // ── Analytics ──
        recordPageView(page) {
            const headers = { 'Content-Type': 'application/json' };
            if (INTERNAL_API_KEY) headers['x-internal-key'] = INTERNAL_API_KEY;
            fetch(API_BASE + '/api/analytics/view', {
                method: 'POST', headers,
                body: JSON.stringify({ page, session: VISITOR_SESSION })
            }).catch(() => {});
        },
        recordShare(post_id, platform) {
            const headers = { 'Content-Type': 'application/json' };
            if (INTERNAL_API_KEY) headers['x-internal-key'] = INTERNAL_API_KEY;
            fetch(API_BASE + '/api/analytics/share', {
                method: 'POST', headers,
                body: JSON.stringify({ post_id, platform })
            }).catch(() => {});
        },
        getAnalytics(from, to) {
            const q = from && to ? `?from=${from}&to=${to}` : '';
            return this._get('/api/analytics/overview' + q);
        },

        // ── Auth ──
        login(password)     { return this._post('/api/auth/login', { password }); },
        logout()            { return this._post('/api/auth/logout', {}); },
        changePassword(cur, nw) { return this._post('/api/auth/change-password', { currentPassword: cur, newPassword: nw }); },

        // ── Contact ──
        sendContact(data)   { return this._post('/api/contact', data); }
    };

    window.getBlogPosts = () => Storage.getPosts();
    window.getSiteInfo  = () => Storage.getSiteInfo();

    // ─────────────────────────────────────────────
    // SECURITY HELPERS
    // ─────────────────────────────────────────────
    function escapeHtml(v) {
        return String(v||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
    }
    function sanitizeUrl(v, fb) {
        const u = String(v||'').trim();
        if (/^(?:[a-zA-Z0-9_\-]+\.html)(?:\?[a-zA-Z0-9%=&_\-]+)?(?:#[a-zA-Z0-9_\-]+)?$/.test(u)) return u;
        if (/^https?:\/\/[^\"><\s]+$/i.test(u)) return u;
        return fb || '#';
    }
    function sanitizeImageUrl(v, fb) {
        const u = String(v||'').trim();
        if (/^(?:[a-zA-Z0-9_\-./]+\.(?:avif|png|jpe?g|webp|svg|gif))$|^(?:https?:\/\/[^\"><\s]+)$/i.test(u)) return u;
        return fb || 'blog.avif';
    }

    const LoginGuard = {
        _key: 'loginAttempts',
        get()  { try { return JSON.parse(localStorage.getItem(this._key)||'{"count":0,"lockedUntil":0}'); } catch { return {count:0,lockedUntil:0}; } },
        save(d){ localStorage.setItem(this._key, JSON.stringify(d)); },
        isLocked()         { return this.get().lockedUntil > Date.now(); },
        lockoutRemaining() { return Math.ceil((this.get().lockedUntil - Date.now()) / 60000); },
        recordFailure()    { const d=this.get(); d.count=(d.count||0)+1; if(d.count>=MAX_LOGIN_ATTEMPTS){d.lockedUntil=Date.now()+LOCKOUT_MS;d.count=0;} this.save(d); },
        reset()            { this.save({count:0,lockedUntil:0}); }
    };

    const AdminSession = {
        isValid()  { return !!localStorage.getItem(SESSION_KEY); },
        create(t)  { localStorage.setItem(SESSION_KEY, t); },
        destroy()  { localStorage.removeItem(SESSION_KEY); }
    };

    // ─────────────────────────────────────────────
    // HIDDEN ADMIN TRIGGER (triple-click slogan)
    // ─────────────────────────────────────────────
    function initHiddenAdminTrigger() {
        const slogan = document.querySelector('.slogan');
        if (!slogan) return;
        let count = 0, timer = null;
        slogan.addEventListener('click', () => {
            count++;
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => { count = 0; }, 800);
            if (count >= 3 && !window.location.pathname.endsWith('admin.html'))
                window.location.href = 'admin.html';
        });
    }

    // ─────────────────────────────────────────────
    // SITE INFO — applied on every page
    // ─────────────────────────────────────────────
    async function applySiteInfo() {
        let info;
        try { info = await Storage.getSiteInfo(); } catch { info = {}; }
        const heroH1 = document.querySelector('.hero-text h1');
        if (heroH1 && info.heroHeading) heroH1.textContent = info.heroHeading;
        const heroP = document.querySelector('.hero-text p');
        if (heroP && info.heroSubtitle) heroP.textContent = info.heroSubtitle;
        const expertiseItems = document.querySelectorAll('.major-item h3');
        if (expertiseItems.length >= 3) {
            if (info.exp1) expertiseItems[0].textContent = info.exp1;
            if (info.exp2) expertiseItems[1].textContent = info.exp2;
            if (info.exp3) expertiseItems[2].textContent = info.exp3;
        }
        const emailLink = document.getElementById('contact-email-link');
        const emailWrap = document.getElementById('contact-email-wrap');
        if (emailLink && info.email) { emailLink.href = 'mailto:' + info.email; emailLink.textContent = info.email; if (emailWrap) emailWrap.style.display = 'block'; }
        const phoneLink = document.getElementById('contact-phone-link');
        const phoneWrap = document.getElementById('contact-phone-wrap');
        if (phoneLink && info.phone) { phoneLink.href = 'tel:' + info.phone; phoneLink.textContent = info.phone; if (phoneWrap) phoneWrap.style.display = 'block'; }
        const footerName = document.querySelector('.footer-bottom p:first-child');
        if (footerName && info.footerName) footerName.textContent = info.footerName;
        const footerTag = document.querySelector('.footer-bottom p:nth-child(2)');
        if (footerTag && info.footerTagline) footerTag.textContent = info.footerTagline;
        const socialAnchors = document.querySelectorAll('.social-links a[target="_blank"]');
        ['linkedin','facebook','twitter','instagram'].forEach((p,i) => { if (socialAnchors[i] && info[p]) socialAnchors[i].href = info[p]; });
    }

    // ─────────────────────────────────────────────
    // CAROUSEL
    // ─────────────────────────────────────────────
    function initCarousel() {
        const wrapper    = document.querySelector('.active-carousel-slides');
        const slides     = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        const arrows     = document.querySelectorAll('.carousel-arrow');
        if (!wrapper || slides.length === 0) return;
        let cur = 0, timer = null;
        wrapper.style.position = 'relative'; wrapper.style.overflow = 'hidden';
        slides.forEach((s,i) => {
            s.style.display='block'; s.style.position=i===0?'relative':'absolute';
            s.style.top='0'; s.style.left='0'; s.style.width='100%';
            s.style.opacity=i===0?'1':'0'; s.style.transition='opacity 0.5s ease,transform 0.5s ease';
            s.style.transform=i===0?'translateX(0)':'translateX(60px)'; s.style.pointerEvents=i===0?'auto':'none';
        });
        function show(idx, dir=1) {
            const prev=cur; cur=(idx+slides.length)%slides.length;
            slides[prev].style.opacity='0'; slides[prev].style.transform=`translateX(${dir*-60}px)`; slides[prev].style.pointerEvents='none'; slides[prev].style.position='absolute';
            slides[cur].style.transition='none'; slides[cur].style.transform=`translateX(${dir*60}px)`; slides[cur].style.opacity='0'; slides[cur].style.position='relative';
            slides[cur].offsetHeight;
            slides[cur].style.transition='opacity 0.5s ease,transform 0.5s ease'; slides[cur].style.opacity='1'; slides[cur].style.transform='translateX(0)'; slides[cur].style.pointerEvents='auto';
            indicators.forEach(d=>d.classList.remove('active')); if(indicators[cur]) indicators[cur].classList.add('active');
        }
        function start() { stop(); timer=setInterval(()=>show(cur+1,1),3500); }
        function stop()  { if(timer) clearInterval(timer); }
        if(indicators[0]) indicators[0].classList.add('active');
        if(arrows.length>=2){ arrows[1].addEventListener('click',()=>{show(cur+1,1);start();}); arrows[0].addEventListener('click',()=>{show(cur-1,-1);start();}); }
        indicators.forEach((d,i)=>d.addEventListener('click',()=>{show(i,i>cur?1:-1);start();}));
        const c=document.querySelector('.approach-carousel');
        if(c){c.addEventListener('mouseenter',stop);c.addEventListener('mouseleave',start);}
        let tx=0;
        wrapper.addEventListener('touchstart',e=>{tx=e.touches[0].clientX;},{passive:true});
        wrapper.addEventListener('touchend',e=>{const d=tx-e.changedTouches[0].clientX;if(Math.abs(d)>40){d>0?show(cur+1,1):show(cur-1,-1);start();}},{passive:true});
        start();
    }

    // ─────────────────────────────────────────────
    // SUBSCRIBE MODAL
    // ─────────────────────────────────────────────
    function initSubscribe() {
        const openBtn = document.getElementById('open-subscribe');
        const closeBtn= document.getElementById('close-subscribe');
        const modal   = document.getElementById('subscribe-modal');
        const form    = document.getElementById('subscribe-form');
        if (openBtn  && modal) openBtn.addEventListener('click', e=>{ e.preventDefault(); modal.style.display='flex'; });
        if (closeBtn && modal) closeBtn.addEventListener('click', ()=>modal.style.display='none');
        if (modal) window.addEventListener('click', e=>{ if(e.target===modal) modal.style.display='none'; });
        if (form) {
            form.addEventListener('submit', async e => {
                e.preventDefault();
                const emailInput = document.getElementById('subscribe-email');
                const email = emailInput?.value.trim().toLowerCase();
                if (!email) return;
                const btn = form.querySelector('button[type="submit"]');
                if (btn) { btn.disabled=true; btn.textContent='Subscribing...'; }
                try {
                    const r = await Storage.addSubscriber(email);
                    modal.style.display = 'none';
                    if (r.already)      alert("You're already subscribed!");
                    else if (r.resent)  alert('Confirmation email resent. Please check your inbox.');
                    else                alert('Thanks! Please check your email to confirm your subscription.');
                    if (emailInput) emailInput.value = '';
                } catch { alert('Something went wrong. Please try again.'); }
                finally { if (btn) { btn.disabled=false; btn.textContent='Subscribe'; } }
            });
        }
    }

    // ─────────────────────────────────────────────
    // HAMBURGER
    // ─────────────────────────────────────────────
    function initHamburger() {
        const hamburger  = document.querySelector('.hamburger');
        const mobileNav  = document.querySelector('.mobile-nav');
        const subLink    = document.querySelector('.mobile-nav .subscribe-link');
        const modal      = document.getElementById('subscribe-modal');
        if (hamburger && mobileNav) hamburger.addEventListener('click', ()=>{ hamburger.classList.toggle('open'); mobileNav.classList.toggle('open'); });
        if (subLink) subLink.addEventListener('click', e=>{ e.preventDefault(); if(modal) modal.style.display='flex'; if(mobileNav) mobileNav.classList.remove('open'); if(hamburger) hamburger.classList.remove('open'); });
    }

    // ─────────────────────────────────────────────
    // SHARE / COPY
    // ─────────────────────────────────────────────
    function copyLink(url, btn) {
        navigator.clipboard.writeText(url).then(()=>{ btn.classList.add('copied'); setTimeout(()=>btn.classList.remove('copied'),2000); });
    }
    function initShareCopyButtons() {
        document.querySelectorAll('.share-copy-btn').forEach(btn => {
            btn.addEventListener('click', ()=>{ const url=btn.dataset.copyUrl||btn.getAttribute('data-copy-url'); if(url) copyLink(url,btn); });
        });
        document.querySelectorAll('.share-icons a,.share-buttons a').forEach(link => {
            link.addEventListener('click', ()=>{
                const postId=document.body.dataset.postId||document.body.dataset.page||'unknown';
                const href=link.href||'';
                let platform='other';
                if(href.includes('twitter.com')||href.includes('x.com')) platform='x';
                else if(href.includes('wa.me')||href.includes('whatsapp')) platform='whatsapp';
                else if(href.includes('linkedin.com')) platform='linkedin';
                else if(href.includes('facebook.com')) platform='facebook';
                Storage.recordShare(postId, platform);
            });
        });
    }

    // ─────────────────────────────────────────────
    // CONTACT FORM
    // ─────────────────────────────────────────────
    function initContactForm() {
        const form = document.querySelector('.contact-form');
        if (!form) return;
        form.addEventListener('submit', async e => {
            e.preventDefault();
            const name    = document.getElementById('name')?.value.trim();
            const email   = document.getElementById('email')?.value.trim();
            const phone   = document.getElementById('phone')?.value.trim();
            const subject = document.getElementById('subject')?.value.trim();
            const message = document.getElementById('message')?.value.trim();
            if (!name||!email||!subject||!message) { alert('Please fill in all required fields.'); return; }
            const btn = form.querySelector('.submit-button');
            if (btn) { btn.disabled=true; btn.textContent='Sending...'; }
            try {
                await Storage.sendContact({ name, email, phone, subject, message });
                alert("Message sent! I'll be in touch soon.");
                form.reset();
            } catch { alert('Problem sending your message. Please try again.'); }
            finally { if(btn){ btn.disabled=false; btn.textContent='Send Message'; } }
        });
    }

    // ─────────────────────────────────────────────
    // SUBSCRIBE/UNSUBSCRIBE PAGE
    // ─────────────────────────────────────────────
    function initSubscribePage() {
        const params = new URLSearchParams(window.location.search);
        const action = params.get('action');
        const token  = params.get('token');
        const msgEl  = document.getElementById('subscribe-page-msg');
        if (!msgEl || !token) return;
        async function doAction() {
            try {
                if (action==='confirm') { await Storage.confirmSubscriber(token); msgEl.innerHTML='<h2>✓ Subscription confirmed!</h2><p>You\'ll receive newsletter and blog updates.</p>'; }
                else if (action==='unsubscribe') { await Storage.unsubscribe(token); msgEl.innerHTML='<h2>Unsubscribed</h2><p>You\'ve been removed from the mailing list.</p>'; }
                else msgEl.textContent='Unknown action.';
            } catch { msgEl.innerHTML='<p style="color:#c0392b">This link is invalid or has already been used.</p>'; }
        }
        doAction();
    }

    // ─────────────────────────────────────────────
    // BLOGS LIST PAGE
    // ─────────────────────────────────────────────
    async function initBlogsPage() {
        Storage.recordPageView('blogs');
        const BASELINE = [{
            id:'baseline-1', title:'Transforming Secondary Education in Ghana - Rethinking SHS for Sustainable Impact',
            date:'2/3/2025', readtime:'3 min read', image:'../images/blog.avif', link:'blog-post1.html', status:'published', is_owner:true
        }];
        const container = document.getElementById('blogs-container');
        if (!container) return;
        container.innerHTML='<p style="text-align:center;color:#aaa;padding:30px;">Loading posts…</p>';
        let dynamic=[];
        try { dynamic = await Storage.getPosts(); } catch { dynamic=[]; }
        const owner=dynamic.filter(p=>p.is_owner), guest=dynamic.filter(p=>!p.is_owner);
        const all=[...owner,...BASELINE,...guest];
        container.innerHTML='';
        if (!all.length) { container.innerHTML='<p style="text-align:center;color:#aaa;padding:30px;">No posts yet.</p>'; return; }
        all.forEach(post => {
            const href   = sanitizeUrl(post.link||`blog-view.html?id=${encodeURIComponent(String(post.id))}`,'blog-view.html');
            const imgSrc = sanitizeImageUrl(post.image||'../images/blog.avif','../images/blog.avif');
            const article= document.createElement('article'); article.className='blog-post'; article.style.marginBottom='24px';
            const a=document.createElement('a'); a.href=href;
            const img=document.createElement('img'); img.src=imgSrc; img.alt=escapeHtml(post.title||'Blog image');
            const h3=document.createElement('h3'); h3.textContent=String(post.title||'Untitled');
            const p1=document.createElement('p'); p1.textContent='Gladstone Deklu, PhD';
            const p2=document.createElement('p'); p2.textContent=`${String(post.date||'').trim()} · ${String(post.readtime||'').trim()}`;
            a.append(img,h3,p1,p2); article.appendChild(a); container.appendChild(article);
        });
    }

    // ─────────────────────────────────────────────
    // BLOG VIEW PAGE
    // ─────────────────────────────────────────────
    async function initBlogViewPage() {
        function formatContent(text) {
            return String(text||'').split(/\n\n+/).map(block=>{
                const t=block.trim();
                return t.startsWith('## ') ? `<h3>${escapeHtml(t.slice(3))}</h3>` : `<p>${escapeHtml(t).replace(/\n/g,'<br>')}</p>`;
            }).join('\n');
        }
        function getExcerpt(text,max) { const p=String(text||'').replace(/##\s*/g,'').replace(/\n/g,' ').trim(); return p.length>max?p.slice(0,max)+'...':p; }
        function setOGTags(post, url) {
            const img=/^https?:\/\//i.test(String(post.image||''))?sanitizeImageUrl(post.image,BASE_URL+'/blog.avif'):BASE_URL+'/'+sanitizeImageUrl(post.image||'blog.avif','blog.avif');
            document.title=String(post.title||'Blog Post')+' | Gladstone Deklu';
            const set=(id,v)=>{const el=document.getElementById(id);if(el)el.setAttribute('content',v);};
            set('og-url',url);set('og-title',post.title||'');set('og-description',getExcerpt(post.content,160));set('og-image',img);
            set('tw-title',post.title||'');set('tw-description',getExcerpt(post.content,160));set('tw-image',img);
        }
        const params=new URLSearchParams(window.location.search);
        const postId=params.get('id');
        const container=document.getElementById('blog-post-content');
        if (!container) return;
        if (!postId) { container.innerHTML='<p style="text-align:center;padding:60px;color:#aaa;">No post found. <a href="blogs.html">Back to blogs</a></p>'; return; }
        let post;
        try { post=await Storage.getPost(postId); }
        catch { container.innerHTML='<p style="text-align:center;padding:60px;color:#aaa;">Post not found. <a href="blogs.html">Back to blogs</a></p>'; return; }
        Storage.recordPageView('post:'+postId);
        const pageUrl=BASE_URL+'/blog-view.html?id='+encodeURIComponent(String(post.id));
        const eu=encodeURIComponent(pageUrl), et=encodeURIComponent(String(post.title||''));
        const safeImg=sanitizeImageUrl(post.image||'../images/blog.avif','../images/blog.avif');
        setOGTags(post,pageUrl);
        document.body.dataset.postId=post.id;
        container.innerHTML=`
            <h2>${escapeHtml(post.title)}</h2>
            <h4>Gladstone Deklu, PhD</h4>
            <h4>${escapeHtml(post.date)} &nbsp;&middot;&nbsp; ${escapeHtml(post.readtime)}</h4>
            <div class="blog-image"><img src="${safeImg}" alt="${escapeHtml(post.title)}"></div>
            <div class="post-body">${formatContent(post.content)}</div>
            <div class="share-section">
                <p class="share-label">Share this post</p>
                <div class="share-buttons">
                    <a class="share-btn share-x" href="https://twitter.com/intent/tweet?text=${et}&url=${eu}" target="_blank" rel="noopener">𝕏 Post on X</a>
                    <a class="share-btn share-whatsapp" href="https://wa.me/?text=${et}+${eu}" target="_blank" rel="noopener">&#128172; WhatsApp</a>
                    <a class="share-btn share-linkedin" href="https://www.linkedin.com/sharing/share-offsite/?url=${eu}" target="_blank" rel="noopener">in LinkedIn</a>
                    <a class="share-btn share-facebook" href="https://www.facebook.com/sharer/sharer.php?u=${eu}" target="_blank" rel="noopener">f Facebook</a>
                    <button class="share-btn share-copy" type="button" data-copy-url="${pageUrl}">&#128279; Copy Link</button>
                </div>
            </div>
            <p style="margin-top:20px;"><a href="blogs.html" style="color:#8B5E34;font-weight:600;text-decoration:none;">&#8592; Back to all blogs</a></p>`;
        const copyBtn=container.querySelector('.share-copy');
        if(copyBtn) copyBtn.addEventListener('click',()=>copyLink(pageUrl,copyBtn));
        initShareCopyButtons();
    }

    // ─────────────────────────────────────────────
    // STATIC BLOG POST 1
    // ─────────────────────────────────────────────
    function initBlogPost1Page() {
        Storage.recordPageView('blog-post1');
        const copyBtn=document.querySelector('.share-copy-btn');
        if (!copyBtn) return;
        const url=BASE_URL+'/blog-post1.html';
        copyBtn.dataset.copyUrl=url;
        copyBtn.addEventListener('click',()=>copyLink(url,copyBtn));
    }

    // ─────────────────────────────────────────────
    // ADMIN PAGE
    // ─────────────────────────────────────────────
    function initAdminPage() {
        const loginCard = document.getElementById('login-card');
        const dashboard = document.getElementById('dashboard');
        if (loginCard) loginCard.style.visibility='hidden';
        if (dashboard) dashboard.style.display='none';

        let editingPostId = null;

        // Date range state — default last 7 days
        const today   = new Date();
        const weekAgo = new Date(today - 7*86400*1000);
        const fmt     = d => d.toISOString().slice(0,10);
        let analyticsFrom = fmt(weekAgo);
        let analyticsTo   = fmt(today);

        const loginBtn          = document.getElementById('login-btn');
        const logoutBtn         = document.getElementById('logout-btn');
        const loginPwdInput     = document.getElementById('login-pwd');
        const loginError        = document.getElementById('login-error');
        const publishBtn        = document.getElementById('publish-btn');
        const saveDraftBtn      = document.getElementById('save-draft-btn');
        const cancelEditBtn     = document.getElementById('cancel-edit-btn');
        const saveSiteInfoBtn   = document.getElementById('save-siteinfo-btn');
        const changePasswordBtn = document.getElementById('change-password-btn');
        const applyRangeBtn     = document.getElementById('analytics-apply');
        const fromInput         = document.getElementById('analytics-from');
        const toInput           = document.getElementById('analytics-to');

        const tabBtns = {
            blogs:       document.getElementById('tab-btn-blogs'),
            messages:    document.getElementById('tab-btn-messages'),
            analytics:   document.getElementById('tab-btn-analytics'),
            subscribers: document.getElementById('tab-btn-subscribers'),
            siteinfo:    document.getElementById('tab-btn-siteinfo'),
            security:    document.getElementById('tab-btn-security')
        };

        // Set default dates in picker
        if (fromInput) fromInput.value = analyticsFrom;
        if (toInput)   toInput.value   = analyticsTo;

        // ── Session check ──
        if (AdminSession.isValid()) showDashboard();
        else { AdminSession.destroy(); if(loginCard){ loginCard.style.visibility='visible'; } }

        function showDashboard() {
            if (loginCard) loginCard.style.display='none';
            if (dashboard) dashboard.style.display='block';
            switchTab('blogs');
            loadUnreadBadge();
        }

        async function loadUnreadBadge() {
            try {
                const msgs = await Storage.getMessages();
                const unread = msgs.filter(m=>!m.read).length;
                const badge = document.getElementById('unread-badge');
                if (badge) { badge.textContent=unread; badge.style.display=unread>0?'inline':'none'; }
            } catch {}
        }

        async function handleLogout() {
            try { await Storage.logout(); } catch {}
            AdminSession.destroy();
            if (dashboard) dashboard.style.display='none';
            if (loginCard) { loginCard.style.display='block'; loginCard.style.visibility='visible'; }
            if (loginError) loginError.style.display='none';
        }

        async function handleLogin() {
            if (LoginGuard.isLocked()) {
                if (loginError) { loginError.textContent=`Too many attempts. Try again in ${LoginGuard.lockoutRemaining()} min.`; loginError.style.display='block'; }
                return;
            }
            const btn=document.getElementById('login-btn');
            if (btn) { btn.disabled=true; btn.textContent='Signing in…'; }
            try {
                const { token } = await Storage.login(loginPwdInput?.value||'');
                LoginGuard.reset();
                AdminSession.create(token);
                if (loginPwdInput) loginPwdInput.value='';
                if (loginError) loginError.style.display='none';
                showDashboard();
            } catch {
                LoginGuard.recordFailure();
                if (loginPwdInput) { loginPwdInput.value=''; loginPwdInput.focus(); }
                if (loginError) {
                    const rem=MAX_LOGIN_ATTEMPTS-(LoginGuard.get().count||0);
                    loginError.textContent=LoginGuard.isLocked()?`Locked for ${LOCKOUT_MS/60000} minutes.`:`Wrong password. ${rem} attempt(s) left.`;
                    loginError.style.display='block';
                }
            } finally { if (btn) { btn.disabled=false; btn.textContent='Sign In'; } }
        }

        // ── Tab switching ──
        function switchTab(name) {
            Object.keys(tabBtns).forEach(t=>{
                const p=document.getElementById('panel-'+t);
                if(p) p.classList.toggle('active', t===name);
                if(tabBtns[t]) tabBtns[t].classList.toggle('active', t===name);
            });
            if (name==='siteinfo')     loadSiteInfoForm();
            if (name==='blogs')        renderPostsList();
            if (name==='analytics')    renderAnalytics();
            if (name==='subscribers')  renderSubscribers();
            if (name==='messages')     renderMessages();
        }

        // ── Post form ──
        function getFormValues() {
            return {
                title:    document.getElementById('b-title')?.value.trim()||'',
                content:  document.getElementById('b-content')?.value.trim()||'',
                readtime: document.getElementById('b-readtime')?.value.trim()||'3 min read',
                image:    document.getElementById('b-image')?.value.trim()||'blog.avif'
            };
        }
        function clearForm() {
            ['b-title','b-content','b-readtime','b-image'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
            editingPostId=null;
            const ft=document.getElementById('form-title'); if(ft) ft.textContent='Write a New Post';
            const badge=document.getElementById('editing-badge'); if(badge) badge.style.display='none';
            if(cancelEditBtn) cancelEditBtn.style.display='none';
        }
        function showSuccess(id) { const el=document.getElementById(id); if(el){el.style.display='inline';setTimeout(()=>el.style.display='none',3000);} }

        async function savePost(status) {
            const { title, content, readtime, image } = getFormValues();
            if (!title||!content) { alert('Please fill in the title and content.'); return; }
            const btn=status==='published'?publishBtn:saveDraftBtn;
            if (btn) { btn.disabled=true; btn.textContent=status==='published'?'Publishing…':'Saving…'; }
            try {
                const date=new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
                if (editingPostId) await Storage.updatePost(editingPostId,{title,content,readtime,image,status,is_owner:true,date});
                else               await Storage.createPost({title,content,readtime,image,status,is_owner:true,date});
                clearForm();
                showSuccess(status==='published'?'b-success-publish':'b-success-draft');
                renderPostsList();
            } catch (err) { alert('Error saving post: '+err.message); }
            finally { if(btn){btn.disabled=false;btn.textContent=status==='published'?'Publish':'Save as Draft';} }
        }

        async function editPost(id) {
            let post;
            try { const all=await Storage.getAllPosts(); post=all.find(p=>String(p.id)===String(id)); } catch {}
            if (!post) return;
            editingPostId=id;
            const map={title:'b-title',content:'b-content',readtime:'b-readtime',image:'b-image'};
            Object.entries(map).forEach(([f,elId])=>{ const el=document.getElementById(elId); if(el) el.value=post[f]||''; });
            const ft=document.getElementById('form-title'); if(ft) ft.textContent='Edit Post';
            const badge=document.getElementById('editing-badge'); if(badge){badge.textContent=`Editing: "${post.title}"`;badge.style.display='block';}
            if(cancelEditBtn) cancelEditBtn.style.display='inline-block';
            document.getElementById('b-title')?.scrollIntoView({behavior:'smooth',block:'center'});
        }

        async function deletePostItem(id) {
            const all=await Storage.getAllPosts().catch(()=>[]);
            const post=all.find(p=>String(p.id)===String(id));
            if (!confirm(`Delete "${post?.title||'this post'}"? This cannot be undone.`)) return;
            try { await Storage.deletePost(id); if(editingPostId===id) clearForm(); renderPostsList(); }
            catch (err) { alert('Error: '+err.message); }
        }

        async function publishDraftItem(id) {
            try {
                const all=await Storage.getAllPosts();
                const post=all.find(p=>String(p.id)===String(id));
                if (!post) return;
                await Storage.updatePost(id,{...post,status:'published',date:post.date||new Date().toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})});
                renderPostsList();
            } catch (err) { alert('Error: '+err.message); }
        }

        async function renderPostsList() {
            const container=document.getElementById('posts-list');
            if (!container) return;
            container.innerHTML='<p style="color:#aaa;text-align:center;padding:20px;">Loading…</p>';
            let posts;
            try { posts=await Storage.getAllPosts(); }
            catch { container.innerHTML='<p style="color:#c0392b">Failed to load posts.</p>'; return; }
            container.innerHTML='';
            if (!posts.length) { container.innerHTML='<p class="no-posts">No posts yet. Write your first one above.</p>'; return; }
            const pub=posts.filter(p=>p.status==='published'), dft=posts.filter(p=>p.status==='draft');
            function renderGroup(group, label) {
                if (!group.length) return;
                const hdr=document.createElement('p'); hdr.className='posts-group-label'; hdr.textContent=label; container.appendChild(hdr);
                group.forEach(post=>{
                    const item=document.createElement('div'); item.className='post-item';
                    const info=document.createElement('div'); info.className='post-item-info';
                    const sb=document.createElement('span'); sb.className=`post-status-badge ${post.status==='published'?'badge-published':'badge-draft'}`; sb.textContent=post.status==='published'?'● Published':'○ Draft';
                    const title=document.createElement('p'); title.className='post-item-title'; title.textContent=String(post.title||'Untitled');
                    const meta=document.createElement('p'); meta.className='post-item-meta'; meta.textContent=`${String(post.date||'No date')} · ${String(post.readtime||'')}`;
                    info.append(sb,title,meta);
                    const actions=document.createElement('div'); actions.className='post-item-actions';
                    if (post.status==='draft') { const pb=document.createElement('button'); pb.className='btn-publish-draft'; pb.textContent='Publish'; pb.addEventListener('click',()=>publishDraftItem(String(post.id))); actions.appendChild(pb); }
                    const eb=document.createElement('button'); eb.className='btn-edit'; eb.textContent='Edit'; eb.addEventListener('click',()=>editPost(String(post.id))); actions.appendChild(eb);
                    const db=document.createElement('button'); db.className='btn-delete'; db.textContent='✕'; db.addEventListener('click',()=>deletePostItem(String(post.id))); actions.appendChild(db);
                    item.append(info,actions); container.appendChild(item);
                });
            }
            renderGroup(dft,`Drafts (${dft.length})`);
            renderGroup(pub,`Published (${pub.length})`);
        }

        // ── Site info form ──
        async function loadSiteInfoForm() {
            let info; try { info=await Storage.getSiteInfo(); } catch { info={}; }
            ['heroHeading','heroSubtitle','exp1','exp2','exp3','email','phone','linkedin','facebook','twitter','instagram','footerName','footerTagline'].forEach(f=>{
                const el=document.getElementById('si-'+f); if(el&&info[f]) el.value=info[f];
            });
        }
        async function saveSiteInfoDash() {
            const btn=document.getElementById('save-siteinfo-btn');
            if(btn){btn.disabled=true;btn.textContent='Saving…';}
            const info={};
            ['heroHeading','heroSubtitle','exp1','exp2','exp3','email','phone','linkedin','facebook','twitter','instagram','footerName','footerTagline'].forEach(f=>{
                const el=document.getElementById('si-'+f); if(el&&el.value.trim()) info[f]=el.value.trim();
            });
            try { await Storage.saveSiteInfo(info); showSuccess('si-success'); }
            catch (err) { alert('Error saving: '+err.message); }
            finally { if(btn){btn.disabled=false;btn.textContent='Save All Changes';} }
        }

        // ── Messages ──
        async function renderMessages() {
            const container=document.getElementById('messages-list');
            if (!container) return;
            container.innerHTML='<p style="color:#aaa;text-align:center;padding:20px;">Loading…</p>';
            let msgs;
            try { msgs=await Storage.getMessages(); }
            catch { container.innerHTML='<p style="color:#c0392b">Failed to load messages.</p>'; return; }
            if (!msgs.length) { container.innerHTML='<p class="no-posts">No messages yet.</p>'; return; }
            const unread=msgs.filter(m=>!m.read).length;
            container.innerHTML=`<p style="font-size:0.84rem;color:#aaa;margin-bottom:16px;">${msgs.length} total · <strong style="color:#c0392b;">${unread} unread</strong></p>`;
            msgs.forEach(msg=>{
                const item=document.createElement('div');
                item.className='message-item '+(msg.read?'read':'unread');
                item.innerHTML=`
                    <div class="message-header">
                        <div>
                            ${!msg.read?'<span class="unread-dot"></span>':''}
                            <span class="message-from">${escapeHtml(msg.name)}</span>
                            <span class="post-status-badge ${msg.read?'badge-read':'badge-unread'}" style="margin-left:8px;">${msg.read?'Read':'Unread'}</span>
                        </div>
                        <button class="btn-delete msg-del" data-id="${escapeHtml(msg.id)}" title="Delete">✕</button>
                    </div>
                    <div class="message-email">✉ <a href="mailto:${escapeHtml(msg.email)}" style="color:#008080;">${escapeHtml(msg.email)}</a>
                        ${msg.phone?` &nbsp;·&nbsp; ☎ ${escapeHtml(msg.phone)}`:''}
                    </div>
                    <div class="message-subject">${escapeHtml(msg.subject)}</div>
                    <div class="message-body">${escapeHtml(msg.message)}</div>
                    <div class="message-meta">${new Date(msg.ts*1000).toLocaleString()}</div>
                    <div class="message-actions">
                        <a class="btn-reply" href="mailto:${escapeHtml(msg.email)}?subject=Re: ${encodeURIComponent(msg.subject)}">Reply via Email</a>
                        ${!msg.read?`<button class="btn-mark-read msg-read" data-id="${escapeHtml(msg.id)}">Mark as Read</button>`:''}
                    </div>`;
                container.appendChild(item);
            });
            container.querySelectorAll('.msg-del').forEach(btn=>{
                btn.addEventListener('click', async ()=>{
                    if (!confirm('Delete this message?')) return;
                    try { await Storage.deleteMessage(btn.dataset.id); renderMessages(); loadUnreadBadge(); }
                    catch { alert('Error deleting message.'); }
                });
            });
            container.querySelectorAll('.msg-read').forEach(btn=>{
                btn.addEventListener('click', async ()=>{
                    try { await Storage.markRead(btn.dataset.id); renderMessages(); loadUnreadBadge(); }
                    catch { alert('Error updating message.'); }
                });
            });
        }

        // ── Analytics with date range ──
        async function renderAnalytics() {
            const container=document.getElementById('analytics-content');
            if (!container) return;
            container.innerHTML='<p style="color:#aaa;text-align:center;padding:30px;">Loading analytics…</p>';
            let data;
            try { data=await Storage.getAnalytics(analyticsFrom, analyticsTo); }
            catch { container.innerHTML='<p style="color:#c0392b;text-align:center;">Failed to load analytics.</p>'; return; }

            const pageRows=(data.byPage||[]).map(({page,views})=>`
                <div class="analytics-row">
                    <span class="analytics-page">${escapeHtml(page)}</span>
                    <span class="analytics-bar-wrap"><span class="analytics-bar" style="width:${Math.min(100,Math.round(views/Math.max(data.totalViews,1)*100))}%"></span></span>
                    <span class="analytics-count">${views}</span>
                </div>`).join('')||'<p class="no-posts">No views in this period.</p>';

            const shareRows=(data.sharesByPlatform||[]).map(({platform,count})=>
                `<span class="share-pill">${escapeHtml(platform)}: <strong>${count}</strong></span>`).join('')||'—';

            container.innerHTML=`
                <div class="analytics-grid">
                    <div class="analytics-card"><div class="analytics-number">${data.totalViews}</div><div class="analytics-label">Page Views</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.uniqueSessions}</div><div class="analytics-label">Unique Sessions</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.totalSubs}</div><div class="analytics-label">Subscribers</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.pendingSubs}</div><div class="analytics-label">Pending Confirm</div></div>
                    <div class="analytics-card ${data.unreadMessages?'unread-highlight':''}"><div class="analytics-number">${data.unreadMessages}</div><div class="analytics-label">Unread Messages</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.totalMessages}</div><div class="analytics-label">Messages (period)</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.totalPublished}</div><div class="analytics-label">Published Posts</div></div>
                    <div class="analytics-card"><div class="analytics-number">${data.totalDrafts}</div><div class="analytics-label">Drafts</div></div>
                </div>
                ${(data.viewsOverTime||[]).length>1?`<div class="analytics-chart-wrap"><h4>Page Views Over Time</h4><canvas id="views-chart" height="120"></canvas></div>`:''}
                ${(data.subsOverTime||[]).length>0?`<div class="analytics-chart-wrap"><h4>New Subscribers</h4><canvas id="subs-chart" height="80"></canvas></div>`:''}
                <div class="analytics-pages"><h4>Views by Page</h4>${pageRows}</div>
                <div class="analytics-pages"><h4>Shares by Platform</h4><p>${shareRows}</p></div>`;

            drawSparkline('views-chart',(data.viewsOverTime||[]).map(p=>p.count),(data.viewsOverTime||[]).map(p=>p.bucket),'#D4AF37');
            drawSparkline('subs-chart', (data.subsOverTime||[]).map(p=>p.count), (data.subsOverTime||[]).map(p=>p.bucket),'#3ecf8e');
        }

        function drawSparkline(canvasId, values, labels, color) {
            const canvas=document.getElementById(canvasId);
            if (!canvas||values.length<2) return;
            const ctx=canvas.getContext('2d');
            const W=canvas.offsetWidth||600, H=canvas.height;
            canvas.width=W;
            const max=Math.max(...values,1), pad=10;
            ctx.clearRect(0,0,W,H);
            ctx.strokeStyle=color; ctx.lineWidth=2; ctx.lineJoin='round';
            ctx.beginPath();
            values.forEach((v,i)=>{ const x=pad+(i/(values.length-1))*(W-2*pad); const y=H-pad-(v/max)*(H-2*pad); i===0?ctx.moveTo(x,y):ctx.lineTo(x,y); });
            ctx.stroke();
            ctx.fillStyle='#888'; ctx.font='10px sans-serif';
            if(labels[0]) ctx.fillText(labels[0],pad,H);
            if(labels[labels.length-1]){ const lw=ctx.measureText(labels[labels.length-1]).width; ctx.fillText(labels[labels.length-1],W-pad-lw,H); }
        }

        // ── Subscribers ──
        async function renderSubscribers() {
            const container=document.getElementById('subscribers-list');
            if (!container) return;
            container.innerHTML='<p style="color:#aaa;">Loading…</p>';
            let subs;
            try { subs=await Storage.getSubscribers(); }
            catch { container.innerHTML='<p style="color:#c0392b">Failed to load.</p>'; return; }
            if (!subs.length) { container.innerHTML='<p class="no-posts">No subscribers yet.</p>'; return; }
            container.innerHTML=`
                <p style="font-size:0.84rem;color:#aaa;margin-bottom:16px;">${subs.length} total · ${subs.filter(s=>s.confirmed).length} confirmed</p>
                <table class="subs-table">
                    <thead><tr><th>Email</th><th>Status</th><th>Date</th><th></th></tr></thead>
                    <tbody>${subs.map(s=>`
                        <tr>
                            <td>${escapeHtml(s.email)}</td>
                            <td><span class="post-status-badge ${s.confirmed?'badge-published':'badge-draft'}">${s.confirmed?'Confirmed':'Pending'}</span></td>
                            <td style="font-size:0.8rem;color:#888;">${new Date(s.created*1000).toLocaleDateString()}</td>
                            <td><button class="btn-delete sub-del" data-id="${escapeHtml(s.id)}" title="Remove">✕</button></td>
                        </tr>`).join('')}
                    </tbody>
                </table>`;
            container.querySelectorAll('.sub-del').forEach(btn=>{
                btn.addEventListener('click', async ()=>{
                    if (!confirm('Remove this subscriber?')) return;
                    try { await Storage.deleteSubscriber(btn.dataset.id); renderSubscribers(); }
                    catch { alert('Error removing subscriber.'); }
                });
            });
        }

        // ── Change password ──
        async function changePassword() {
            const cur=document.getElementById('sec-current')?.value||'';
            const nw =document.getElementById('sec-new')?.value||'';
            const cnf=document.getElementById('sec-confirm')?.value||'';
            if (nw!==cnf) { showSecMsg('Passwords do not match.',false); return; }
            try {
                await Storage.changePassword(cur,nw);
                ['sec-current','sec-new','sec-confirm'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
                showSecMsg('✓ Password updated.',true);
            } catch (err) { showSecMsg(err.message||'Error updating password.',false); }
        }
        function showSecMsg(text,ok) {
            const el=document.getElementById('sec-msg');
            if(!el) return;
            el.textContent=text; el.style.color=ok?'#2e7d32':'#c0392b'; el.style.display='block';
            setTimeout(()=>el.style.display='none',6000);
        }

        // ── Date range event handlers ──
        if (applyRangeBtn) {
            applyRangeBtn.addEventListener('click', ()=>{
                if(fromInput&&toInput&&fromInput.value&&toInput.value){
                    analyticsFrom=fromInput.value;
                    analyticsTo=toInput.value;
                    document.querySelectorAll('.quick-btn').forEach(b=>b.classList.remove('active'));
                    renderAnalytics();
                }
            });
        }

        // Quick preset buttons (Today, 7 days, 30 days, etc.)
        document.querySelectorAll('.quick-btn').forEach(btn=>{
            btn.addEventListener('click', ()=>{
                const days=parseInt(btn.dataset.days||'7',10);
                const to=new Date(); const from=new Date(to-(days-1)*86400*1000);
                analyticsFrom=fmt(from); analyticsTo=fmt(to);
                if(fromInput) fromInput.value=analyticsFrom;
                if(toInput)   toInput.value=analyticsTo;
                document.querySelectorAll('.quick-btn').forEach(b=>b.classList.remove('active'));
                btn.classList.add('active');
                renderAnalytics();
            });
        });

        // ── Wire up all events ──
        if(loginBtn)        loginBtn.addEventListener('click', handleLogin);
        if(loginPwdInput)   loginPwdInput.addEventListener('keydown', e=>{ if(e.key==='Enter') handleLogin(); });
        if(logoutBtn)       logoutBtn.addEventListener('click', handleLogout);
        if(publishBtn)      publishBtn.addEventListener('click', ()=>savePost('published'));
        if(saveDraftBtn)    saveDraftBtn.addEventListener('click', ()=>savePost('draft'));
        if(cancelEditBtn)   cancelEditBtn.addEventListener('click', clearForm);
        if(saveSiteInfoBtn) saveSiteInfoBtn.addEventListener('click', saveSiteInfoDash);
        if(changePasswordBtn) changePasswordBtn.addEventListener('click', changePassword);
        Object.entries(tabBtns).forEach(([name,btn])=>{ if(btn) btn.addEventListener('click',()=>switchTab(name)); });
    }

    // ─────────────────────────────────────────────
    // PAGE ROUTER
    // ─────────────────────────────────────────────
    function initPage() {
        initHiddenAdminTrigger();
        applySiteInfo();
        initCarousel();
        initSubscribe();
        initHamburger();
        initShareCopyButtons();
        initContactForm();
        const page=document.body.dataset.page;
        if (page==='blogs')      initBlogsPage();
        if (page==='blog-view')  initBlogViewPage();
        if (page==='blog-post1') initBlogPost1Page();
        if (page==='admin')      initAdminPage();
        if (page==='subscribe')  initSubscribePage();
    }

    initPage();
});