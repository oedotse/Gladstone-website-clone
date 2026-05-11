document.addEventListener('DOMContentLoaded', () => {
    const DEFAULT_ADMIN_PASSWORD_HASH = '84e8580581b57a4db4709a87c90e2ddd7e104f35ce3cab7b59f719038a64a915'; // SHA-256 for default password "Olloncca12"
    const BASE_URL = 'https://yourdomain.com';

    window.getBlogPosts = function() {
        try { return JSON.parse(localStorage.getItem('blogPosts') || '[]'); }
        catch { return []; }
    };

    window.saveBlogPosts = function(posts) {
        localStorage.setItem('blogPosts', JSON.stringify(posts));
    };

    window.getSiteInfo = function() {
        try { return JSON.parse(localStorage.getItem('siteInfo') || '{}'); }
        catch { return {}; }
    };

    window.saveSiteInfo = function(info) {
        localStorage.setItem('siteInfo', JSON.stringify(info));
    };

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
        const safeAbsolute = /^https?:\/\/[^"><\s]+$/i;
        if (safeHtmlPage.test(url) || safeAbsolute.test(url)) return url;
        return fallback || '#';
    }

    function sanitizeImageUrl(value, fallback) {
        const url = String(value || '').trim();
        const safeImage = /^(?:[a-zA-Z0-9_\-./]+\.(?:avif|png|jpe?g|webp|svg|gif))$|^(?:https?:\/\/[^"><\s]+)$/i;
        if (safeImage.test(url)) return url;
        return fallback || 'blog.avif';
    }
    function initHiddenAdminTrigger() {
        const slogan = document.querySelector('.slogan');
        if (!slogan) return;
        let clickCount = 0;
        let clickTimer = null;

        slogan.addEventListener('click', () => {
            clickCount += 1;
            if (clickTimer) clearTimeout(clickTimer);
            clickTimer = setTimeout(() => {
                clickCount = 0;
                clickTimer = null;
            }, 800);
            if (clickCount >= 3 && !window.location.pathname.endsWith('admin.html')) {
                window.location.href = 'admin.html';
            }
        });
    }
    function getStoredAdminHash() {
        return localStorage.getItem('adminPasswordHash') || DEFAULT_ADMIN_PASSWORD_HASH;
    }

    async function hashPassword(value) {
        const encoder = new TextEncoder();
        const data = await crypto.subtle.digest('SHA-256', encoder.encode(value));
        return Array.from(new Uint8Array(data)).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function verifyAdminPassword(input) {
        const hash = await hashPassword(input);
        return hash === getStoredAdminHash();
    }

    function copyLink(url, button) {
        navigator.clipboard.writeText(url).then(() => {
            button.classList.add('copied');
            setTimeout(() => button.classList.remove('copied'), 2000);
        });
    }

    function applySiteInfo() {
        const info = getSiteInfo();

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

        const contactH1 = document.querySelector('.contact-page h1');
        if (contactH1 && info.contactHeading) contactH1.textContent = info.contactHeading;
        const contactP = document.querySelector('.contact-page > p');
        if (contactP && info.contactIntro) contactP.textContent = info.contactIntro;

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
        const platforms = ['linkedin','facebook','twitter','instagram'];
        socialAnchors.forEach((a, i) => {
            if (platforms[i] && info[platforms[i]]) a.href = info[platforms[i]];
        });
    }

    function initCarousel() {
        const slidesWrapper = document.querySelector('.active-carousel-slides');
        const slides = document.querySelectorAll('.carousel-slide');
        const indicators = document.querySelectorAll('.indicator');
        const arrows = document.querySelectorAll('.carousel-arrow');

        if (!slidesWrapper || slides.length === 0) return;

        let currentIndex = 0;
        let autoPlayTimer = null;
        const AUTOPLAY_DELAY = 3500;

        slidesWrapper.style.position = 'relative';
        slidesWrapper.style.overflow = 'hidden';

        slides.forEach((slide, i) => {
            slide.style.display = 'block';
            slide.style.position = i === 0 ? 'relative' : 'absolute';
            slide.style.top = '0';
            slide.style.left = '0';
            slide.style.width = '100%';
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

    function initSubscribe() {
        const openSubscribe = document.getElementById('open-subscribe');
        const closeSubscribe = document.getElementById('close-subscribe');
        const subscribeModal = document.getElementById('subscribe-modal');
        const subscribeForm = document.getElementById('subscribe-form');

        if (openSubscribe && subscribeModal) {
            openSubscribe.addEventListener('click', e => {
                e.preventDefault();
                subscribeModal.style.display = 'flex';
            });
        }

        if (closeSubscribe && subscribeModal) {
            closeSubscribe.addEventListener('click', () => subscribeModal.style.display = 'none');
        }

        if (subscribeModal) {
            window.addEventListener('click', e => { if (e.target === subscribeModal) subscribeModal.style.display = 'none'; });
        }

        if (subscribeForm) {
            subscribeForm.addEventListener('submit', e => {
                e.preventDefault();
                alert('Thank you for subscribing!');
                subscribeModal.style.display = 'none';
            });
        }
    }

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

    function initShareCopyButtons() {
        const copyButtons = document.querySelectorAll('.share-copy-btn');
        copyButtons.forEach(button => {
            button.addEventListener('click', () => {
                const url = button.dataset.copyUrl || button.getAttribute('data-copy-url');
                if (url) copyLink(url, button);
            });
        });
    }

    function initBlogsPage() {
        const BASELINE_POSTS = [
            {
                id: 'baseline-1',
                title: 'Transforming Secondary Education in Ghana - Rethinking SHS for Sustainable Impact',
                date: '2/3/2025',
                readtime: '3 min read',
                image: 'blog.avif',
                link: 'blog-post1.html',
                isOwner: true
            }
        ];

        const container = document.getElementById('blogs-container');
        if (!container) return;

        const dynamic = getBlogPosts();
        const ownerPosts = dynamic.filter(p => p.isOwner);
        const guestPosts = dynamic.filter(p => !p.isOwner);
        const allPosts = [...ownerPosts, ...BASELINE_POSTS, ...guestPosts];

        container.innerHTML = '';
        if (allPosts.length === 0) {
            const empty = document.createElement('p');
            empty.style.cssText = 'text-align:center;color:#aaa;padding:30px;';
            empty.textContent = 'No posts yet.';
            container.appendChild(empty);
            return;
        }

        allPosts.forEach(post => {
            const href = sanitizeUrl(post.link || `blog-view.html?id=${encodeURIComponent(String(post.id))}`, 'blog-view.html');
            const imgSrc = sanitizeImageUrl(post.image || 'blog.avif', 'blog.avif');

            const article = document.createElement('article');
            article.className = 'blog-post';
            article.style.marginBottom = '24px';

            const anchor = document.createElement('a');
            anchor.href = href;

            const img = document.createElement('img');
            img.src = imgSrc;
            img.alt = escapeHtml(post.title || 'Blog image');

            const title = document.createElement('h3');
            title.textContent = String(post.title || 'Untitled');

            const author = document.createElement('p');
            author.textContent = 'Gladstone Deklu, PhD';

            const meta = document.createElement('p');
            meta.textContent = `${String(post.date || '').trim()} · ${String(post.readtime || '').trim()}`.trim();

            anchor.appendChild(img);
            anchor.appendChild(title);
            anchor.appendChild(author);
            anchor.appendChild(meta);
            article.appendChild(anchor);
            container.appendChild(article);
        });
    }

    function initBlogViewPage() {
        function formatContent(text) {
            return String(text || '')
                .split(/\n\n+/)
                .map(block => {
                    const trimmed = block.trim();
                    if (trimmed.startsWith('## ')) {
                        return `<h3>${escapeHtml(trimmed.slice(3))}</h3>`;
                    }
                    return `<p>${escapeHtml(trimmed).replace(/\n/g, '<br>')}</p>`;
                })
                .join('\n');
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

            document.getElementById('og-url').setAttribute('content', pageUrl);
            document.getElementById('og-title').setAttribute('content', post.title || '');
            document.getElementById('og-description').setAttribute('content', description);
            document.getElementById('og-image').setAttribute('content', imageUrl);

            document.getElementById('tw-title').setAttribute('content', post.title || '');
            document.getElementById('tw-description').setAttribute('content', description);
            document.getElementById('tw-image').setAttribute('content', imageUrl);
        }

        const params = new URLSearchParams(window.location.search);
        const postId = params.get('id');
        const container = document.getElementById('blog-post-content');
        if (!container) return;

        if (!postId) {
            container.innerHTML = '<p style="text-align:center;padding:60px;color:#aaa;">No post found. <a href="blogs.html">Back to blogs</a></p>';
            return;
        }

        const posts = getBlogPosts();
        const post = posts.find(p => p.id === postId);
        if (!post) {
            container.innerHTML = '<p style="text-align:center;padding:60px;color:#aaa;">Post not found. <a href="blogs.html">Back to blogs</a></p>';
            return;
        }

        const pageUrl = BASE_URL + '/blog-view.html?id=' + encodeURIComponent(String(post.id));
        const encodedUrl = encodeURIComponent(pageUrl);
        const encodedTitle = encodeURIComponent(String(post.title || ''));
        const safeImageSrc = sanitizeImageUrl(post.image || 'blog.avif', BASE_URL + '/blog.avif');
        setOGTags(post, pageUrl);

        container.innerHTML = `
            <h2>${escapeHtml(post.title)}</h2>
            <h4>Gladstone Deklu, PhD</h4>
            <h4>${escapeHtml(post.date)} &nbsp;&middot;&nbsp; ${escapeHtml(post.readtime)}</h4>
            <div class="blog-image">
                <img src="${safeImageSrc}" alt="${escapeHtml(post.title)}">
            </div>
            <div class="post-body">
                ${formatContent(post.content)}
            </div>

            <div class="share-section">
                <p class="share-label">Share this post</p>
                <div class="share-buttons">
                    <a class="share-btn share-x" href="https://twitter.com/intent/tweet?text=${encodedTitle}&url=${encodedUrl}" target="_blank" rel="noopener">𝕏 &nbsp;Post on X</a>
                    <a class="share-btn share-whatsapp" href="https://wa.me/?text=${encodedTitle}+${encodedUrl}" target="_blank" rel="noopener">&#128172; WhatsApp</a>
                    <a class="share-btn share-linkedin" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}" target="_blank" rel="noopener">in LinkedIn</a>
                    <a class="share-btn share-facebook" href="https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}" target="_blank" rel="noopener">f Facebook</a>
                    <button class="share-btn share-copy" type="button" data-copy-url="${pageUrl}">&#128279; Copy Link</button>
                </div>
            </div>

            <p style="margin-top:20px;"><a href="blogs.html" style="color:#8B5E34;font-weight:600;text-decoration:none;">&#8592; Back to all blogs</a></p>
        `;

        const copyButton = container.querySelector('.share-copy');
        if (copyButton) {
            copyButton.addEventListener('click', () => copyLink(pageUrl, copyButton));
        }
    }

    function initBlogPost1Page() {
        const copyButton = document.querySelector('.share-copy-btn');
        if (!copyButton) return;
        const pageUrl = 'https://yourdomain.com/blog-post1.html';
        copyButton.dataset.copyUrl = pageUrl;
        copyButton.addEventListener('click', () => copyLink(pageUrl, copyButton));
    }

    function initAdminPage() {
        const loginBtn = document.getElementById('login-btn');
        const logoutBtn = document.getElementById('logout-btn');
        const publishBtn = document.getElementById('publish-btn');
        const saveSiteInfoBtn = document.getElementById('save-siteinfo-btn');
        const changePasswordBtn = document.getElementById('change-password-btn');
        const loginPwdInput = document.getElementById('login-pwd');
        const tabBtns = {
            blogs: document.getElementById('tab-btn-blogs'),
            siteinfo: document.getElementById('tab-btn-siteinfo'),
            security: document.getElementById('tab-btn-security')
        };

        function showDashboard() {
            document.getElementById('login-card').style.display = 'none';
            document.getElementById('dashboard').style.display = 'block';
            switchTab('blogs');
        }

        function switchTab(name) {
            ['blogs','siteinfo','security'].forEach(t => {
                document.getElementById('panel-' + t).classList.toggle('active', t === name);
                if (tabBtns[t]) tabBtns[t].classList.toggle('active', t === name);
            });
            if (name === 'siteinfo') loadSiteInfoForm();
            if (name === 'blogs') renderPostsList();
        }

        async function handleLogin() {
            const input = loginPwdInput ? loginPwdInput.value : '';
            if (await verifyAdminPassword(input)) {
                sessionStorage.setItem('adminLoggedIn', 'true');
                if (loginPwdInput) loginPwdInput.value = '';
                document.getElementById('login-error').style.display = 'none';
                showDashboard();
            } else {
                document.getElementById('login-error').style.display = 'block';
                if (loginPwdInput) {
                    loginPwdInput.value = '';
                    loginPwdInput.focus();
                }
            }
        }

        function handleLogout() {
            sessionStorage.removeItem('adminLoggedIn');
            document.getElementById('dashboard').style.display = 'none';
            document.getElementById('login-card').style.display = 'block';
        }

        async function publishPost() {
            const title = document.getElementById('b-title').value.trim();
            const content = document.getElementById('b-content').value.trim();
            const readtime = document.getElementById('b-readtime').value.trim() || '3 min read';
            const image = document.getElementById('b-image').value.trim() || 'blog.avif';
            if (!title || !content) { alert('Please fill in the title and content.'); return; }

            const posts = getBlogPosts();
            posts.unshift({
                id: Date.now().toString(),
                title,
                content,
                readtime,
                image,
                date: new Date().toLocaleDateString('en-GB', { day:'numeric', month:'short', year:'numeric' }),
                isOwner: true
            });
            saveBlogPosts(posts);
            ['b-title','b-content','b-readtime','b-image'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
            const s = document.getElementById('b-success');
            if (s) {
                s.style.display = 'inline';
                setTimeout(() => s.style.display = 'none', 3000);
            }
            renderPostsList();
        }

        function deletePost(id) {
            if (!confirm('Delete this post? This cannot be undone.')) return;
            saveBlogPosts(getBlogPosts().filter(p => p.id !== id));
            renderPostsList();
        }

        function renderPostsList() {
            const posts = getBlogPosts();
            const container = document.getElementById('posts-list');
            if (!container) return;
            container.innerHTML = '';
            if (posts.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'no-posts';
                empty.textContent = 'No posts yet. Write your first one above.';
                container.appendChild(empty);
                return;
            }

            posts.forEach(post => {
                const item = document.createElement('div');
                item.className = 'post-item';

                const info = document.createElement('div');
                const title = document.createElement('p');
                title.className = 'post-item-title';
                title.textContent = String(post.title || 'Untitled');

                const meta = document.createElement('p');
                meta.className = 'post-item-meta';
                meta.textContent = `${String(post.date || '')} · ${String(post.readtime || '')}`.trim();

                info.appendChild(title);
                info.appendChild(meta);

                const button = document.createElement('button');
                button.className = 'btn-delete';
                button.type = 'button';
                button.title = 'Delete';
                button.textContent = '✕';
                button.addEventListener('click', () => deletePost(String(post.id)));

                item.appendChild(info);
                item.appendChild(button);
                container.appendChild(item);
            });
        }

        function loadSiteInfoForm() {
            const info = getSiteInfo();
            ['heroHeading','heroSubtitle','exp1','exp2','exp3',
             'email','phone','linkedin','facebook','twitter','instagram',
             'footerName','footerTagline'].forEach(f => {
                const el = document.getElementById('si-' + f);
                if (el && info[f]) el.value = info[f];
            });
        }

        function saveSiteInfoDash() {
            const info = getSiteInfo();
            ['heroHeading','heroSubtitle','exp1','exp2','exp3',
             'email','phone','linkedin','facebook','twitter','instagram',
             'footerName','footerTagline'].forEach(f => {
                const el = document.getElementById('si-' + f);
                if (el && el.value.trim()) info[f] = el.value.trim();
            });
            saveSiteInfo(info);
            const s = document.getElementById('si-success');
            if (s) {
                s.style.display = 'inline';
                setTimeout(() => s.style.display = 'none', 4000);
            }
        }

        async function changePassword() {
            const current = document.getElementById('sec-current').value;
            const newPwd = document.getElementById('sec-new').value;
            const confirm = document.getElementById('sec-confirm').value;
            if (!await verifyAdminPassword(current)) { showSecMsg('Current password is incorrect.', false); return; }
            if (newPwd.length < 6) { showSecMsg('New password must be at least 6 characters.', false); return; }
            if (newPwd !== confirm) { showSecMsg('Passwords do not match.', false); return; }
            localStorage.setItem('adminPasswordHash', await hashPassword(newPwd));
            ['sec-current','sec-new','sec-confirm'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
            showSecMsg('✓ Password updated successfully.', true);
        }

        function showSecMsg(text, ok) {
            const el = document.getElementById('sec-msg');
            if (!el) return;
            el.textContent = text;
            el.style.color = ok ? '#2e7d32' : '#c0392b';
            el.style.display = 'block';
            setTimeout(() => el.style.display = 'none', 4000);
        }

        if (sessionStorage.getItem('adminLoggedIn') === 'true') {
            showDashboard();
        }

        if (loginBtn) loginBtn.addEventListener('click', () => handleLogin());
        if (loginPwdInput) {
            loginPwdInput.addEventListener('keydown', e => { if (e.key === 'Enter') handleLogin(); });
        }
        if (logoutBtn) logoutBtn.addEventListener('click', handleLogout);
        if (publishBtn) publishBtn.addEventListener('click', publishPost);
        if (saveSiteInfoBtn) saveSiteInfoBtn.addEventListener('click', saveSiteInfoDash);
        if (changePasswordBtn) changePasswordBtn.addEventListener('click', changePassword);

        if (tabBtns.blogs) tabBtns.blogs.addEventListener('click', () => switchTab('blogs'));
        if (tabBtns.siteinfo) tabBtns.siteinfo.addEventListener('click', () => switchTab('siteinfo'));
        if (tabBtns.security) tabBtns.security.addEventListener('click', () => switchTab('security'));
    }

    function initPage() {
        initHiddenAdminTrigger();
        applySiteInfo();
        initCarousel();
        initSubscribe();
        initHamburger();
        initShareCopyButtons();

        const page = document.body.dataset.page;
        if (page === 'blogs') initBlogsPage();
        if (page === 'blog-view') initBlogViewPage();
        if (page === 'blog-post1') initBlogPost1Page();
        if (page === 'admin') initAdminPage();
    }

    initPage();
});