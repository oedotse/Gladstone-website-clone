/**
 * script.js — Gladstone Deklu Personal Website
 *
 * ARCHITECTURE NOTE (Database Migration):
 * All data reads/writes go through the `Storage` module below.
 * When a backend is ready, replace ONLY the methods in `Storage`
 * with fetch() calls to your API. Nothing else in this file needs changing.
 *
 * Current storage: localStorage (client-side only — single-device).
 * Production storage: replace Storage methods with server API calls.
 */

document.addEventListener('DOMContentLoaded', () => {

    // ─────────────────────────────────────────────
    // CONSTANTS
    // ─────────────────────────────────────────────
    const DEFAULT_ADMIN_PASSWORD_HASH = '84e8580581b57a4db4709a87c90e2ddd7e104f35ce3cab7b59f719038a64a915'; // SHA-256 of "Olloncca12"
    const BASE_URL = 'https://yourdomain.com';
    const SESSION_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
    const MAX_LOGIN_ATTEMPTS = 5;
    const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

    // ─────────────────────────────────────────────
    // STORAGE MODULE
    // ─────────────────────────────────────────────
    // TODO (backend): Replace each method body with a fetch() call
    // to your server API. Keep method signatures identical.
    const Storage = {
        getPosts() {
            // TODO (backend): return await fetch('/api/posts').then(r => r.json())
            try { return JSON.parse(localStorage.getItem('blogPosts') || '[]'); }
            catch { return []; }
        },
        savePosts(posts) {
            // TODO (backend): return await fetch('/api/posts', { method:'PUT', body: JSON.stringify(posts) })
            localStorage.setItem('blogPosts', JSON.stringify(posts));
        },
        getSiteInfo() {
            // TODO (backend): return await fetch('/api/siteinfo').then(r => r.json())
            try { return JSON.parse(localStorage.getItem('siteInfo') || '{}'); }
            catch { return {}; }
        },
        saveSiteInfo(info) {
            // TODO (backend): return await fetch('/api/siteinfo', { method:'PUT', body: JSON.stringify(info) })
            localStorage.setItem('siteInfo', JSON.stringify(info));
        },
        getSubscribers() {
            // TODO (backend): return await fetch('/api/subscribers').then(r => r.json())
            try { return JSON.parse(localStorage.getItem('subscribers') || '[]'); }
            catch { return []; }
        },
        addSubscriber(email) {
            // TODO (backend): return await fetch('/api/subscribers', { method:'POST', body: JSON.stringify({ email }) })
            const subs = this.getSubscribers();
            if (!subs.includes(email)) { subs.push(email); localStorage.setItem('subscribers', JSON.stringify(subs)); }
        },
        getAnalytics() {
            // TODO (backend): return await fetch('/api/analytics').then(r => r.json())
            // NOTE: Real page views require server-side tracking (cookies/sessions).
            // The values here are placeholders until a backend is connected.
            try { return JSON.parse(localStorage.getItem('analytics') || '{}'); }
            catch { return {}; }
        },
        recordPageView(page) {
            // TODO (backend): fire-and-forget ping to server analytics endpoint
            const a = this.getAnalytics();
            a.views = a.views || {};
            a.views[page] = (a.views[page] || 0) + 1;
            a.totalViews = (a.totalViews || 0) + 1;
            localStorage.setItem('analytics', JSON.stringify(a));
        }
    };

    // Expose globally so pages can call them
    window.getBlogPosts  = () => Storage.getPosts();
    window.saveBlogPosts = (p) => Storage.savePosts(p);
    window.getSiteInfo   = () => Storage.getSiteInfo();
    window.saveSiteInfo  = (i) => Storage.saveSiteInfo(i);

    // ─────────────────────────────────────────────
    // SECURITY HELPERS
    // ─────────────────────────────────────────────
    function escapeHtml(value) {
        return String(value || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function sanitizeUrl(value, fallback) {
        const url = String(value || '').trim();
        const safeHtmlPage = /^(?:[a-zA-Z0-9_\-]+\.html)(?:\?[a-zA-Z0-9%=&_\-]+)?(?:#[a-zA-Z0-9_\-]+)?$/;
        const safeAbsolute = /^https?:\/\/[^\"><\s]+$/i;
        if (safeHtmlPage.test(url) || safeAbsolute.test(url)) return url;
        return fallback || '#';
    }

    function sanitizeImageUrl(value, fallback) {
        const url = String(value || '').trim();
        const safeImage = /^(?:[a-zA-Z0-9_\-./]+\.(?:avif|png|jpe?g|webp|svg|gif))$|^(?:https?:\/\/[^\"><\s]+)$/i;
        if (safeImage.test(url)) return url;
        return fallback || 'blog.avif';
    }

    async function hashPassword(value) {
        const encoder = new TextEncoder();
        const data = await crypto.subtle.digest('SHA-256', encoder.encode(value));
        return Array.from(new Uint8Array(data)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function getStoredAdminHash() {
        return localStorage.getItem('adminPasswordHash') || DEFAULT_ADMIN_PASSWORD_HASH;
    }

    async function verifyAdminPassword(input) {
        const hash = await hashPassword(input);
        return hash === getStoredAdminHash();
    }

    // Rate limiter for login attempts
    const LoginGuard = {
        _key: 'loginAttempts',
        get() {
            try { return JSON.parse(localStorage.getItem(this._key) || '{"count":0,"lockedUntil":0}'); }
            catch { return { count: 0, lockedUntil: 0 }; }
        },
        save(data) { localStorage.setItem(this._key, JSON.stringify(data)); },
        isLocked() {
            const d = this.get();
            return d.lockedUntil > Date.now();
        },
        lockoutRemaining() {
            return Math.ceil((this.get().lockedUntil - Date.now()) / 60000);
        },
        recordFailure() {
            const d = this.get();
            d.count = (d.count || 0) + 1;
            if (d.count >= MAX_LOGIN_ATTEMPTS) {
                d.lockedUntil = Date.now() + LOCKOUT_MS;
                d.count = 0;
            }
            this.save(d);
        },
        reset() { this.save({ count: 0, lockedUntil: 0 }); }
    };

    // Session management
    const AdminSession = {
        _key: 'adminSession',
        create() {
            sessionStorage.setItem(this._key, JSON.stringify({ created: Date.now() }));
        },
        isValid() {
            try {
                const s = JSON.parse(sessionStorage.getItem(this._key) || 'null');
                if (!s) return false;
                return (Date.now() - s.created) < SESSION_TIMEOUT_MS;
            } catch { return false; }
        },
        destroy() { sessionStorage.removeItem(this._key); },
        refresh() {
            if (this.isValid()) {
                sessionStorage.setItem(this._key, JSON.stringify({ created: Date.now() }));
            }
        }
    };

    // ─────────────────────────────────────────────
    // HIDDEN ADMIN TRIGGER (triple-click slogan)
    // ─────────────────────────────────────────────
    function initHiddenAdminTrigger() {
        const slogan = document.querySelector('.slogan');
        if (!slogan) return;
        let clickCount = 0, clickTimer = null;
        slogan.addEventListener('click', () => {
            clickCount++;
            if (clickTimer) clearTimeout(clickTimer);
            clickTimer = setTimeout(() => { clickCount = 0; clickTimer = null; }, 800);
            if (clickCount >= 3 && !window.location.pathname.endsWith('admin.html')) {
                window.location.href = 'admin.html';
            }
        });
    }

    // ─────────────────────────────────────────────
    // SITE INFO APPLICATOR (runs on every page)
    // ─────────────────────────────────────────────
    function applySiteInfo() {
        const info = Storage.getSiteInfo();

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
        if (emailLink && info.email) {
            emailLink.href = 'mailto:' + escapeHtml(info.email);
            emailLink.textContent = info.email;
            if (emailWrap) emailWrap.style.display = 'block';
        }

        const phoneLink = document.getElementById('contact-phone-link');
        const phoneWrap = document.getElementById('contact-phone-wrap');
        if (phoneLink && info.phone) {
            phoneLink.href = 'tel:' + escapeHtml(info.phone);
            phoneLink.textContent = info.phone;
            if (phoneWrap) phoneWrap.style.display = 'block';
        }

        const footerName = document.querySelector('.footer-bottom p:first-child');
        if (footerName && info.footerName) footerName.textContent = info.footerName;
        const footerTagline = document.querySelector('.footer-bottom p:nth-child(2)');
        if (footerTagline && info.footerTagline) footerTagline.textContent = info.footerTagline;

        const socialAnchors = document.querySelectorAll('.social-links a[target="_blank"]');
        ['linkedin', 'facebook', 'twitter', 'instagram'].forEach((platform, i) => {
            if (socialAnchors[i] && info[platform]) socialAnchors[i].href = info[platform];
        });
    }

    // ─────────────────────────────────────────────
    // CAROUSEL
    // ─────────────────────────────────────────────
    function initCarousel() {
        const slidesWrapper = document.querySelector('.active-carousel-slides');
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        const arrows = document.querySelectorAll('.carousel-arrow');

        if (!slidesWrapper || slides.length === 0) return;

        let currentIndex = 0, autoPlayTimer = null;
        const AUTOPLAY_DELAY = 3500;

        slidesWrapper.style.position = 'relative';
        slidesWrapper.style.overflow = 'hidden';

        slides.forEach((slide, i) => {
            slide.style.display = 'block';
            slide.style.position = i === 0 ? 'relative' : 'absolute';
            slide.style.top = '0'; slide.style.left = '0'; slide.style.width = '100%';
            slide.style.opacity = i === 0 ? '1' : '0';
            slide.style.transition = 'opacity 0.5s ease, transform 0.5s ease';
            slide.style.transform = i === 0 ? 'translateX(0)' : 'translateX(60px)';
            slide.style.pointerEvents = i === 0 ? 'auto' : 'none';
        });

        function showSlide(index, direction = 1) {
            const prev = currentIndex;
            currentIndex = (index + slides.length) % slides.length;
            slides[prev].style.opacity = '0';
            slides[prev].style.transform = `translateX(${direction * -60}px)`;
            slides[prev].style.pointerEvents = 'none';
            slides[prev].style.position = 'absolute';
            slides[currentIndex].style.transition = 'none';
            slides[currentIndex].style.transform = `translateX(${direction * 60}px)`;
            slides[currentIndex].style.opacity = '0';
            slides[currentIndex].style.position = 'relative';
            slides[currentIndex].offsetHeight;
            slides[currentIndex].style.transition = 'opacity 0.5s ease, transform 0.5s ease';
            slides[currentIndex].style.opacity = '1';
            slides[currentIndex].style.transform = 'translateX(0)';
            slides[currentIndex].style.pointerEvents = 'auto';
            indicators.forEach(d => d.classList.remove('active'));
            if (indicators[currentIndex]) indicators[currentIndex].classList.add('active');
        }

        function startAutoPlay() {
            stopAutoPlay();
            autoPlayTimer = setInterval(() => showSlide(currentIndex + 1, 1), AUTOPLAY_DELAY);
        }
        function stopAutoPlay() { if (autoPlayTimer) clearInterval(autoPlayTimer); }

        if (indicators[0]) indicators[0].classList.add('active');
        if (arrows.length >= 2) {
            arrows[1].addEventListener('click', () => { showSlide(currentIndex + 1, 1); startAutoPlay(); });
            arrows[0].addEventListener('click', () => { showSlide(currentIndex - 1, -1); startAutoPlay(); });
        }

        indicators.forEach((dot, i) => {
            dot.addEventListener('click', () => { showSlide(i, i > currentIndex ? 1 : -1); startAutoPlay(); });
        });

        const carouselEl = document.querySelector('.approach-carousel');
        if (carouselEl) {
            carouselEl.addEventListener('mouseenter', stopAutoPlay);
            carouselEl.addEventListener('mouseleave', startAutoPlay);
        }

        let touchStartX = 0;
        slidesWrapper.addEventListener('touchstart', e => { touchStartX = e.touches[0].clientX; }, { passive: true });
        slidesWrapper.addEventListener('touchend', e => {
            const diff = touchStartX - e.changedTouches[0].clientX;
            if (Math.abs(diff) > 40) {
                diff > 0 ? showSlide(currentIndex + 1, 1) : showSlide(currentIndex - 1, -1);
                startAutoPlay();
            }
        }, { passive: true });

        startAutoPlay();
    }

    // ─────────────────────────────────────────────
    // SUBSCRIBE MODAL
    // ─────────────────────────────────────────────
    function initSubscribe() {
        const openBtn = document.getElementById('open-subscribe');
        const closeBtn = document.getElementById('close-subscribe');
        const modal = document.getElementById('subscribe-modal');
        const form = document.getElementById('subscribe-form');

        if (openBtn && modal) openBtn.addEventListener('click', e => { e.preventDefault(); modal.style.display = 'flex'; });
        if (closeBtn && modal) closeBtn.addEventListener('click', () => modal.style.display = 'none');
        if (modal) window.addEventListener('click', e => { if (e.target === modal) modal.style.display = 'none'; });

        if (form) {
            form.addEventListener('submit', e => {
                e.preventDefault();
                const emailInput = document.getElementById('subscribe-email');
                if (emailInput && emailInput.value) {
                    Storage.addSubscriber(emailInput.value.trim().toLowerCase());
                }
                alert('Thank you for subscribing!');
                modal.style.display = 'none';
            });
        }
    }

    // ─────────────────────────────────────────────
    // HAMBURGER MENU
    // ─────────────────────────────────────────────
    function initHamburger() {
        const hamburger = document.querySelector('.hamburger');
        const mobileNav = document.querySelector('.mobile-nav');
        const mobileSubLink = document.querySelector('.mobile-nav .subscribe-link');
        const subscribeModal = document.getElementById('subscribe-modal');

        if (hamburger && mobileNav) {
            hamburger.addEventListener('click', () => {
                hamburger.classList.toggle('open');
                mobileNav.classList.toggle('open');
            });
        }
        if (mobileSubLink) {
            mobileSubLink.addEventListener('click', e => {
                e.preventDefault();
                if (subscribeModal) subscribeModal.style.display = 'flex';
                if (mobileNav) mobileNav.classList.remove('open');
                if (hamburger) hamburger.classList.remove('open');
            });
        }
    }

    // ─────────────────────────────────────────────
    // SHARE / COPY
    // ─────────────────────────────────────────────
    function copyLink(url, button) {
        navigator.clipboard.writeText(url).then(() => {
            button.classList.add('copied');
            setTimeout(() => button.classList.remove('copied'), 2000);
        });
    }

    function initShareCopyButtons() {
        document.querySelectorAll('.share-copy-btn').forEach(button => {
            button.addEventListener('click', () => {
                const url = button.dataset.copyUrl || button.getAttribute('data-copy-url');
                if (url) copyLink(url, button);
            });
        });
    }

    // ─────────────────────────────────────────────
    // BLOGS LIST PAGE
    // ─────────────────────────────────────────────
    function initBlogsPage() {
        Storage.recordPageView('blogs');

        const BASELINE_POSTS = [{
            id: 'baseline-1',
            title: 'Transforming Secondary Education in Ghana - Rethinking SHS for Sustainable Impact',
            date: '2/3/2025', readtime: '3 min read', image: '../images/blog.avif',
            link: 'blog-post1.html', status: 'published', isOwner: true
        }];

        const container = document.getElementById('blogs-container');
        if (!container) return;

        const dynamic = Storage.getPosts().filter(p => p.status === 'published');
        const ownerPosts = dynamic.filter(p => p.isOwner);
        const guestPosts = dynamic.filter(p => !p.isOwner);
        const allPosts = [...ownerPosts, ...BASELINE_POSTS, ...guestPosts];

        container.innerHTML = '';
        if (allPosts.length === 0) {
            container.innerHTML = '<p style="text-align:center;color:#aaa;padding:30px;">No posts yet.</p>';
            return;
        }

        allPosts.forEach(post => {
            const href = sanitizeUrl(post.link || `blog-view.html?id=${encodeURIComponent(String(post.id))}`, 'blog-view.html');
            const imgSrc = sanitizeImageUrl(post.image || '../images/blog.avif', '../images/blog.avif');
            const article = document.createElement('article');
            article.className = 'blog-post';
            article.style.marginBottom = '24px';
            const anchor = document.createElement('a');
            anchor.href = href;
            const img = document.createElement('img');
            img.src = imgSrc; img.alt = escapeHtml(post.title || 'Blog image');
            const title = document.createElement('h3');
            title.textContent = String(post.title || 'Untitled');
            const author = document.createElement('p');
            author.textContent = 'Gladstone Deklu, PhD';
            const meta = document.createElement('p');
            meta.textContent = `${String(post.date || '').trim()} · ${String(post.readtime || '').trim()}`;
            anchor.append(img, title, author, meta);
            article.appendChild(anchor);
            container.appendChild(article);
        });
    }

    // ─────────────────────────────────────────────
    // DYNAMIC BLOG VIEW PAGE
    // ─────────────────────────────────────────────
    function initBlogViewPage() {
        function formatContent(text) {
            return String(text || '').split(/\n\n+/).map(block => {
                const t = block.trim();
                return t.startsWith('## ')
                    ? `<h3>${escapeHtml(t.slice(3))}</h3>`
                    : `<p>${escapeHtml(t).replace(/\n/g, '<br>')}</p>`;
            }).join('\n');
        }
        function getExcerpt(text, maxLen) {
            const plain = String(text || '').replace(/##\s*/g, '').replace(/\n/g, ' ').trim();
            return plain.length > maxLen ? plain.slice(0, maxLen) + '...' : plain;
        }
        function setOGTags(post, pageUrl) {
            const imageUrl = /^https?:\/\//i.test(String(post.image || ''))
                ? sanitizeImageUrl(post.image, BASE_URL + '/blog.avif')
                : BASE_URL + '/' + sanitizeImageUrl(post.image || 'blog.avif', 'blog.avif');
            const description = getExcerpt(post.content, 160);
            document.title = String(post.title || 'Blog Post') + ' | Gladstone Deklu';
            const set = (id, val) => { const el = document.getElementById(id); if (el) el.setAttribute('content', val); };
            set('og-url', pageUrl); set('og-title', post.title || ''); set('og-description', description); set('og-image', imageUrl);
            set('tw-title', post.title || ''); set('tw-description', description); set('tw-image', imageUrl);
        }

        const params = new URLSearchParams(window.location.search);
        const postId = params.get('id');
        const container = document.getElementById('blog-post-content');
        if (!container) return;

        if (!postId) {
            container.innerHTML = '<p style="text-align:center;padding:60px;color:#aaa;">No post found. <a href="blogs.html">Back to blogs</a></p>';
            return;
        }

        const post = Storage.getPosts().find(p => p.id === postId);
        if (!post || post.status !== 'published') {
            container.innerHTML = '<p style="text-align:center;padding:60px;color:#aaa;">Post not found. <a href="blogs.html">Back to blogs</a></p>';
            return;
        }

        Storage.recordPageView('post:' + postId);
        const pageUrl = BASE_URL + '/blog-view.html?id=' + encodeURIComponent(String(post.id));
        const encodedUrl = encodeURIComponent(pageUrl);
        const encodedTitle = encodeURIComponent(String(post.title || ''));
        const safeImageSrc = sanitizeImageUrl(post.image || '../images/blog.avif', '../images/blog.avif');
        setOGTags(post, pageUrl);

        container.innerHTML = `
            <h2>${escapeHtml(post.title)}</h2>
            <h4>Gladstone Deklu, PhD</h4>
            <h4>${escapeHtml(post.date)} &nbsp;&middot;&nbsp; ${escapeHtml(post.readtime)}</h4>
            <div class="blog-image"><img src="${safeImageSrc}" alt="${escapeHtml(post.title)}"></div>
            <div class="post-body">${formatContent(post.content)}</div>
            <div class="share-section">
                <p class="share-label">Share this post</p>
                <div class="share-buttons">
                    <a class="share-btn share-x" href="https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}" target="_blank" rel="noopener">𝕏 Post on X</a>
                    <a class="share-btn share-whatsapp" href="https://wa.me/?text=${encodedTitle}+${encodedUrl}" target="_blank" rel="noopener">&#128172; WhatsApp</a>
                    <a class="share-btn share-linkedin" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}" target="_blank" rel="noopener">in LinkedIn</a>
                    <a class="share-btn share-facebook" href="https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}" target="_blank" rel="noopener">f Facebook</a>
                    <button class="share-btn share-copy" type="button" data-copy-url="${pageUrl}">&#128279; Copy Link</button>
                </div>
            </div>
            <p style="margin-top:20px;"><a href="blogs.html" style="color:#8B5E34;font-weight:600;text-decoration:none;">&#8592; Back to all blogs</a></p>
        `;

        const copyButton = container.querySelector('.share-copy');
        if (copyButton) copyButton.addEventListener('click', () => copyLink(pageUrl, copyButton));
    }

    // ─────────────────────────────────────────────
    // STATIC BLOG POST 1 PAGE
    // ─────────────────────────────────────────────
    function initBlogPost1Page() {
        Storage.recordPageView('blog-post1');
        const copyButton = document.querySelector('.share-copy-btn');
        if (!copyButton) return;
        const pageUrl = 'https://yourdomain.com/blog-post1.html';
        copyButton.dataset.copyUrl = pageUrl;
        copyButton.addEventListener('click', () => copyLink(pageUrl, copyButton));
    }

    // ─────────────────────────────────────────────
    // ADMIN PAGE
    // ─────────────────────────────────────────────
    function initAdminPage() {
        // Guard: hide everything until auth is confirmed
        const loginCard = document.getElementById('login-card');
        const dashboard = document.getElementById('dashboard');
        if (loginCard) loginCard.style.visibility = 'hidden';
        if (dashboard) dashboard.style.display = 'none';

        let editingPostId = null; // tracks which post is being edited

        // ── Auth UI elements ──
        const loginBtn  = document.getElementById('login-btn');
        const logoutBtn = document.getElementById('logout-btn');
        const loginPwdInput = document.getElementById('login-pwd');
        const loginError = document.getElementById('login-error');

        // ── Tab buttons ──
        const tabBtns = {
            blogs:    document.getElementById('tab-btn-blogs'),
            siteinfo: document.getElementById('tab-btn-siteinfo'),
            security: document.getElementById('tab-btn-security'),
            analytics: document.getElementById('tab-btn-analytics')
        };

        // ── Form buttons ──
        const publishBtn        = document.getElementById('publish-btn');
        const saveDraftBtn      = document.getElementById('save-draft-btn');
        const cancelEditBtn     = document.getElementById('cancel-edit-btn');
        const saveSiteInfoBtn   = document.getElementById('save-siteinfo-btn');
        const changePasswordBtn = document.getElementById('change-password-btn');

        // ────────────────────────────
        // SESSION CHECK
        // ────────────────────────────
        if (AdminSession.isValid()) {
            showDashboard();
        } else {
            AdminSession.destroy();
            if (loginCard) loginCard.style.visibility = 'visible';
        }

        // Refresh session on activity
        ['click', 'keydown'].forEach(event => {
            document.addEventListener(event, () => AdminSession.refresh(), { passive: true });
        });

        // Auto-logout on session expiry
        setInterval(() => {
            if (dashboard && dashboard.style.display !== 'none' && !AdminSession.isValid()) {
                handleLogout();
                alert('Your session has expired. Please sign in again.');
            }
        }, 60000); // check every minute

        // ────────────────────────────
        // SHOW / HIDE DASHBOARD
        // ────────────────────────────
        function showDashboard() {
            if (loginCard) loginCard.style.display = 'none';
            if (dashboard) dashboard.style.display = 'block';
            switchTab('blogs');
        }

        function handleLogout() {
            AdminSession.destroy();
            if (dashboard) dashboard.style.display = 'none';
            if (loginCard) { loginCard.style.display = 'block'; loginCard.style.visibility = 'visible'; }
            if (loginError) loginError.style.display = 'none';
        }

        // ────────────────────────────
        // LOGIN WITH RATE LIMITING
        // ────────────────────────────
        async function handleLogin() {
            if (LoginGuard.isLocked()) {
                if (loginError) {
                    loginError.textContent = `Too many failed attempts. Try again in ${LoginGuard.lockoutRemaining()} minute(s).`;
                    loginError.style.display = 'block';
                }
                return;
            }

            const input = loginPwdInput ? loginPwdInput.value : '';
            if (await verifyAdminPassword(input)) {
                LoginGuard.reset();
                AdminSession.create();
                if (loginPwdInput) loginPwdInput.value = '';
                if (loginError) loginError.style.display = 'none';
                showDashboard();
            } else {
                LoginGuard.recordFailure();
                if (loginPwdInput) { loginPwdInput.value = ''; loginPwdInput.focus(); }
                if (loginError) {
                    const remaining = MAX_LOGIN_ATTEMPTS - (LoginGuard.get().count || 0);
                    if (LoginGuard.isLocked()) {
                        loginError.textContent = `Account locked for ${LOCKOUT_MS / 60000} minutes after too many failed attempts.`;
                    } else {
                        loginError.textContent = `Incorrect password. ${remaining} attempt(s) remaining before lockout.`;
                    }
                    loginError.style.display = 'block';
                }
            }
        }

        // ────────────────────────────
        // TAB SWITCHING
        // ────────────────────────────
        function switchTab(name) {
            ['blogs', 'siteinfo', 'security', 'analytics'].forEach(t => {
                const panel = document.getElementById('panel-' + t);
                if (panel) panel.classList.toggle('active', t === name);
                if (tabBtns[t]) tabBtns[t].classList.toggle('active', t === name);
            });
            if (name === 'siteinfo') loadSiteInfoForm();
            if (name === 'blogs') renderPostsList();
            if (name === 'analytics') renderAnalytics();
        }

        // ────────────────────────────
        // POST FORM HELPERS
        // ────────────────────────────
        function getFormValues() {
            return {
                title:    document.getElementById('b-title')?.value.trim() || '',
                content:  document.getElementById('b-content')?.value.trim() || '',
                readtime: document.getElementById('b-readtime')?.value.trim() || '3 min read',
                image:    document.getElementById('b-image')?.value.trim() || 'blog.avif'
            };
        }

        function clearForm() {
            ['b-title', 'b-content', 'b-readtime', 'b-image'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.value = '';
            });
            editingPostId = null;
            const formTitle = document.getElementById('form-title');
            if (formTitle) formTitle.textContent = 'Write a New Post';
            if (cancelEditBtn) cancelEditBtn.style.display = 'none';
            const editingBadge = document.getElementById('editing-badge');
            if (editingBadge) editingBadge.style.display = 'none';
        }

        function showSuccess(id) {
            const el = document.getElementById(id);
            if (el) { el.style.display = 'inline'; setTimeout(() => el.style.display = 'none', 3000); }
        }

        // ────────────────────────────
        // PUBLISH POST
        // ────────────────────────────
        function savePost(status) {
            const { title, content, readtime, image } = getFormValues();
            if (!title || !content) { alert('Please fill in the title and content.'); return; }

            const posts = Storage.getPosts();

            if (editingPostId) {
                // Update existing post
                const idx = posts.findIndex(p => p.id === editingPostId);
                if (idx !== -1) {
                    posts[idx] = { ...posts[idx], title, content, readtime, image, status };
                    if (status === 'published' && !posts[idx].date) {
                        posts[idx].date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
                    }
                }
            } else {
                // New post
                posts.unshift({
                    id: Date.now().toString(),
                    title, content, readtime, image, status,
                    isOwner: true,
                    date: status === 'published'
                        ? new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
                        : null
                });
            }

            Storage.savePosts(posts);
            clearForm();
            showSuccess(status === 'published' ? 'b-success-publish' : 'b-success-draft');
            renderPostsList();
        }

        // ────────────────────────────
        // EDIT POST — load into form
        // ────────────────────────────
        function editPost(id) {
            const post = Storage.getPosts().find(p => p.id === id);
            if (!post) return;
            editingPostId = id;
            const set = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val || ''; };
            set('b-title', post.title);
            set('b-content', post.content);
            set('b-readtime', post.readtime);
            set('b-image', post.image);

            const formTitle = document.getElementById('form-title');
            if (formTitle) formTitle.textContent = 'Edit Post';
            const editingBadge = document.getElementById('editing-badge');
            if (editingBadge) { editingBadge.textContent = `Editing: "${post.title}"`; editingBadge.style.display = 'block'; }
            if (cancelEditBtn) cancelEditBtn.style.display = 'inline-block';

            // Scroll to form
            document.getElementById('b-title')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }

        // ────────────────────────────
        // DELETE POST
        // ────────────────────────────
        function deletePost(id) {
            const post = Storage.getPosts().find(p => p.id === id);
            if (!confirm(`Delete "${post?.title || 'this post'}"? This cannot be undone.`)) return;
            Storage.savePosts(Storage.getPosts().filter(p => p.id !== id));
            if (editingPostId === id) clearForm();
            renderPostsList();
        }

        // ────────────────────────────
        // PUBLISH DRAFT
        // ────────────────────────────
        function publishDraft(id) {
            const posts = Storage.getPosts();
            const idx = posts.findIndex(p => p.id === id);
            if (idx === -1) return;
            posts[idx].status = 'published';
            if (!posts[idx].date) {
                posts[idx].date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
            }
            Storage.savePosts(posts);
            renderPostsList();
        }

        // ────────────────────────────
        // RENDER POSTS LIST
        // ────────────────────────────
        function renderPostsList() {
            const posts = Storage.getPosts();
            const container = document.getElementById('posts-list');
            if (!container) return;
            container.innerHTML = '';

            if (posts.length === 0) {
                container.innerHTML = '<p class="no-posts">No posts yet. Write your first one above.</p>';
                return;
            }

            // Section headers
            const published = posts.filter(p => p.status === 'published');
            const drafts = posts.filter(p => p.status === 'draft');

            function renderGroup(groupPosts, label) {
                if (groupPosts.length === 0) return;
                const header = document.createElement('p');
                header.className = 'posts-group-label';
                header.textContent = label;
                container.appendChild(header);

                groupPosts.forEach(post => {
                    const item = document.createElement('div');
                    item.className = 'post-item';

                    const info = document.createElement('div');
                    info.className = 'post-item-info';

                    const statusBadge = document.createElement('span');
                    statusBadge.className = `post-status-badge ${post.status === 'published' ? 'badge-published' : 'badge-draft'}`;
                    statusBadge.textContent = post.status === 'published' ? '● Published' : '○ Draft';

                    const title = document.createElement('p');
                    title.className = 'post-item-title';
                    title.textContent = String(post.title || 'Untitled');

                    const meta = document.createElement('p');
                    meta.className = 'post-item-meta';
                    meta.textContent = `${String(post.date || 'No date')} · ${String(post.readtime || '')}`;

                    info.append(statusBadge, title, meta);

                    const actions = document.createElement('div');
                    actions.className = 'post-item-actions';

                    const editBtn = document.createElement('button');
                    editBtn.className = 'btn-edit';
                    editBtn.textContent = 'Edit';
                    editBtn.title = 'Edit post';
                    editBtn.addEventListener('click', () => editPost(String(post.id)));

                    if (post.status === 'draft') {
                        const pubDraftBtn = document.createElement('button');
                        pubDraftBtn.className = 'btn-publish-draft';
                        pubDraftBtn.textContent = 'Publish';
                        pubDraftBtn.title = 'Publish this draft';
                        pubDraftBtn.addEventListener('click', () => publishDraft(String(post.id)));
                        actions.appendChild(pubDraftBtn);
                    }

                    actions.appendChild(editBtn);

                    const deleteBtn = document.createElement('button');
                    deleteBtn.className = 'btn-delete';
                    deleteBtn.type = 'button';
                    deleteBtn.title = 'Delete post';
                    deleteBtn.textContent = '✕';
                    deleteBtn.addEventListener('click', () => deletePost(String(post.id)));
                    actions.appendChild(deleteBtn);

                    item.append(info, actions);
                    container.appendChild(item);
                });
            }

            renderGroup(drafts, `Drafts (${drafts.length})`);
            renderGroup(published, `Published (${published.length})`);
        }

        // ────────────────────────────
        // SITE INFO FORM
        // ────────────────────────────
        function loadSiteInfoForm() {
            const info = Storage.getSiteInfo();
            ['heroHeading', 'heroSubtitle', 'exp1', 'exp2', 'exp3',
             'email', 'phone', 'linkedin', 'facebook', 'twitter', 'instagram',
             'footerName', 'footerTagline'].forEach(f => {
                const el = document.getElementById('si-' + f);
                if (el && info[f]) el.value = info[f];
            });
        }

        function saveSiteInfoDash() {
            const info = Storage.getSiteInfo();
            ['heroHeading', 'heroSubtitle', 'exp1', 'exp2', 'exp3',
             'email', 'phone', 'linkedin', 'facebook', 'twitter', 'instagram',
             'footerName', 'footerTagline'].forEach(f => {
                const el = document.getElementById('si-' + f);
                if (el && el.value.trim()) info[f] = el.value.trim();
            });
            Storage.saveSiteInfo(info);
            showSuccess('si-success');
        }

        // ────────────────────────────
        // ANALYTICS
        // ────────────────────────────
        function renderAnalytics() {
            const posts = Storage.getPosts();
            const published = posts.filter(p => p.status === 'published').length;
            const drafts = posts.filter(p => p.status === 'draft').length;
            const subscribers = Storage.getSubscribers().length;
            const analytics = Storage.getAnalytics();
            const totalViews = analytics.totalViews || 0;

            const container = document.getElementById('analytics-content');
            if (!container) return;

            // Page breakdown
            const views = analytics.views || {};
            const pageRows = Object.entries(views)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10)
                .map(([page, count]) => `
                    <div class="analytics-row">
                        <span class="analytics-page">${escapeHtml(page)}</span>
                        <span class="analytics-bar-wrap">
                            <span class="analytics-bar" style="width:${Math.min(100, Math.round(count / Math.max(totalViews, 1) * 100))}%"></span>
                        </span>
                        <span class="analytics-count">${count}</span>
                    </div>
                `).join('') || '<p class="no-posts">No page views recorded yet.</p>';

            container.innerHTML = `
                <div class="analytics-grid">
                    <div class="analytics-card">
                        <div class="analytics-number">${published + drafts}</div>
                        <div class="analytics-label">Total Posts</div>
                    </div>
                    <div class="analytics-card">
                        <div class="analytics-number">${published}</div>
                        <div class="analytics-label">Published</div>
                    </div>
                    <div class="analytics-card">
                        <div class="analytics-number">${drafts}</div>
                        <div class="analytics-label">Drafts</div>
                    </div>
                    <div class="analytics-card">
                        <div class="analytics-number">${subscribers}</div>
                        <div class="analytics-label">Subscribers</div>
                    </div>
                    <div class="analytics-card">
                        <div class="analytics-number">${totalViews}</div>
                        <div class="analytics-label">Page Views*</div>
                    </div>
                </div>
                <div class="analytics-note">
                    ⚠️ * Page view data is currently device-local and approximate.
                    Connect a backend to get accurate, cross-device analytics.
                    This section will be enhanced once the server is live.
                </div>
                <div class="analytics-pages">
                    <h4>Views by Page</h4>
                    ${pageRows}
                </div>
            `;
        }

        // ────────────────────────────
        // PASSWORD CHANGE
        // ────────────────────────────
        async function changePassword() {
            const current = document.getElementById('sec-current')?.value || '';
            const newPwd  = document.getElementById('sec-new')?.value || '';
            const confirm = document.getElementById('sec-confirm')?.value || '';

            if (!await verifyAdminPassword(current)) { showSecMsg('Current password is incorrect.', false); return; }
            if (newPwd.length < 8) { showSecMsg('New password must be at least 8 characters.', false); return; }
            if (newPwd !== confirm) { showSecMsg('Passwords do not match.', false); return; }

            // Strength check
            const strong = /[A-Z]/.test(newPwd) && /[0-9]/.test(newPwd);
            if (!strong) { showSecMsg('Password should contain at least one uppercase letter and one number.', false); return; }

            localStorage.setItem('adminPasswordHash', await hashPassword(newPwd));
            ['sec-current', 'sec-new', 'sec-confirm'].forEach(id => {
                const el = document.getElementById(id); if (el) el.value = '';
            });
            showSecMsg('✓ Password updated successfully.', true);
        }

        function showSecMsg(text, ok) {
            const el = document.getElementById('sec-msg');
            if (!el) return;
            el.textContent = text;
            el.style.color = ok ? '#2e7d32' : '#c0392b';
            el.style.display = 'block';
            setTimeout(() => el.style.display = 'none', 5000);
        }

        // ────────────────────────────
        // EVENT BINDINGS
        // ────────────────────────────
        if (loginBtn)  loginBtn.addEventListener('click', handleLogin);
        if (loginPwdInput) loginPwdInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleLogin(); });
        if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);

        if (publishBtn)    publishBtn.addEventListener('click', () => savePost('published'));
        if (saveDraftBtn)  saveDraftBtn.addEventListener('click', () => savePost('draft'));
        if (cancelEditBtn) cancelEditBtn.addEventListener('click', clearForm);

        if (saveSiteInfoBtn)   saveSiteInfoBtn.addEventListener('click', saveSiteInfoDash);
        if (changePasswordBtn) changePasswordBtn.addEventListener('click', changePassword);

        Object.entries(tabBtns).forEach(([name, btn]) => {
            if (btn) btn.addEventListener('click', () => switchTab(name));
        });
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

        const page = document.body.dataset.page;
        if (page === 'blogs')      initBlogsPage();
        if (page === 'blog-view')  initBlogViewPage();
        if (page === 'blog-post1') initBlogPost1Page();
        if (page === 'admin')      initAdminPage();
    }

    initPage();
});