// Public test pages: list (tests.html) and one test (test.html). No login, no cookies.
//
// All text from the API is put on the page with textContent, never innerHTML, because test
// questions and options are written by users. Titles, descriptions and subjects are stored
// HTML-escaped by the backend, so they are decoded first (DOMParser does not run scripts).
(function () {
    'use strict';

    var SITE_URL = 'https://majestic-praline-3d0121.netlify.app';
    var API = (window.API_BASE_URL || 'https://quiz-app-0flj.onrender.com/api') + '/public/tests';

    function decode(text) {
        if (!text) return '';
        var doc = new DOMParser().parseFromString(String(text), 'text/html');
        return doc.documentElement.textContent || '';
    }

    function el(tag, attrs, children) {
        var node = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (key) {
            if (key === 'text') node.textContent = attrs[key];
            else if (key === 'className') node.className = attrs[key];
            else node.setAttribute(key, attrs[key]);
        });
        (children || []).forEach(function (child) { if (child) node.appendChild(child); });
        return node;
    }

    // The API runs on a free Render instance that sleeps when idle and takes up to a minute to
    // wake. Give up after 90 seconds so the page never stays on "Loading" forever.
    var REQUEST_TIMEOUT_MS = 90000;
    var WAKE_NOTICE_MS = 5000;
    var WAKE_MESSAGE = 'Waking up the server. Free hosting sleeps when nobody visits, so the first load can take up to a minute.';

    function getJson(url) {
        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS) : null;
        return fetch(url, {
            credentials: 'omit',
            headers: { Accept: 'application/json' },
            signal: controller ? controller.signal : undefined
        })
            .then(function (res) { return res.json().then(function (body) { return { status: res.status, body: body }; }); })
            .finally(function () { if (timer) clearTimeout(timer); });
    }

    // Shows `loading` now and, if the request is still running after a few seconds, explains the wait.
    function loadWithNotice(container, loading, request) {
        showStatus(container, loading);
        var notice = setTimeout(function () { showStatus(container, WAKE_MESSAGE); }, WAKE_NOTICE_MS);
        return request().finally(function () { clearTimeout(notice); });
    }

    function setMeta(title, description, canonicalPath) {
        document.title = title;
        var desc = document.querySelector('meta[name="description"]');
        if (desc) desc.setAttribute('content', description);
        var canonical = document.querySelector('link[rel="canonical"]');
        if (!canonical) {
            canonical = el('link', { rel: 'canonical' });
            document.head.appendChild(canonical);
        }
        canonical.setAttribute('href', SITE_URL + canonicalPath);
        ['og:title', 'twitter:title'].forEach(function (name) {
            var m = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
            if (m) m.setAttribute('content', title);
        });
        ['og:description', 'twitter:description'].forEach(function (name) {
            var m = document.querySelector('meta[property="' + name + '"], meta[name="' + name + '"]');
            if (m) m.setAttribute('content', description);
        });
        var ogUrl = document.querySelector('meta[property="og:url"]');
        if (!ogUrl) {
            ogUrl = el('meta', { property: 'og:url' });
            document.head.appendChild(ogUrl);
        }
        ogUrl.setAttribute('content', SITE_URL + canonicalPath);
    }

    function statusLabel(status) {
        if (status === 'completed') return 'Practice mode';
        if (status === 'active') return 'Live now';
        return 'Open to join';
    }

    function metaLine(test) {
        var parts = [
            decode(test.subject),
            test.questionCount + (test.questionCount === 1 ? ' question' : ' questions'),
            test.duration + ' min'
        ];
        if (test.participantCount > 0) {
            parts.push(test.participantCount + (test.participantCount === 1 ? ' player' : ' players'));
        }
        return el('div', { className: 'pt-meta' }, parts.map(function (p) { return el('span', { text: p }); }));
    }

    function showStatus(container, message) {
        container.textContent = '';
        container.appendChild(el('p', { className: 'pt-status', text: message }));
    }

    // ---------- tests.html ----------
    function renderList(container, pager, page) {
        loadWithNotice(container, 'Loading public quizzes...', function () {
            return getJson(API + '?page=' + page + '&limit=20');
        }).then(function (res) {
            if (!res.body || !res.body.success) throw new Error('bad response');
            var tests = res.body.tests || [];
            container.textContent = '';
            if (tests.length === 0) {
                showStatus(container, 'No public quizzes yet. Sign up free and create the first one.');
                return;
            }
            var list = el('ul', { className: 'pt-list' });
            tests.forEach(function (test) {
                var title = decode(test.title);
                var href = 'test.html?id=' + encodeURIComponent(test.id);
                list.appendChild(el('li', { className: 'pt-card' }, [
                    el('span', { className: 'pt-badge', text: statusLabel(test.status) }),
                    el('h2', {}, [el('a', { href: href, text: title })]),
                    test.description ? el('p', { text: decode(test.description) }) : null,
                    metaLine(test)
                ]));
            });
            container.appendChild(list);

            var p = res.body.pagination || {};
            pager.textContent = '';
            if (p.page > 1) pager.appendChild(el('a', { className: 'pt-btn secondary', href: '?page=' + (p.page - 1), text: 'Newer' }));
            else pager.appendChild(el('span'));
            if (p.page < p.totalPages) pager.appendChild(el('a', { className: 'pt-btn secondary', href: '?page=' + (p.page + 1), text: 'Older' }));
        }).catch(function () {
            showStatus(container, 'Could not load quizzes right now. The server may be waking up, so please try again in a minute.');
        });
    }

    // ---------- test.html ----------
    function renderTest(container, id) {
        if (!/^[a-f0-9]{24}$/i.test(id || '')) {
            showStatus(container, 'This quiz link is not valid.');
            return;
        }
        loadWithNotice(container, 'Loading quiz...', function () {
            return getJson(API + '/' + encodeURIComponent(id));
        }).then(function (res) {
            if (res.status === 404) {
                showStatus(container, 'This quiz is not public or no longer exists.');
                setRobots('noindex');
                return;
            }
            if (!res.body || !res.body.success) throw new Error('bad response');
            var test = res.body.test;
            var title = decode(test.title);
            var subject = decode(test.subject);
            var description = decode(test.description) ||
                (subject + ' quiz with ' + test.questionCount + ' questions. Try it free on Quiz World.');
            setMeta(title + ' - ' + subject + ' Quiz | Quiz World', description.slice(0, 160), '/test.html?id=' + test.id);
            addJsonLd(test, title, description);

            container.textContent = '';
            container.appendChild(el('span', { className: 'pt-badge', text: statusLabel(test.status) }));
            container.appendChild(el('h1', { text: title }));
            if (test.description) container.appendChild(el('p', { className: 'pt-lead', text: decode(test.description) }));
            container.appendChild(metaLine(test));
            var pageUrl = SITE_URL + '/test.html?id=' + test.id;
            container.appendChild(shareBar(function () {
                return 'Try this ' + subject + ' quiz on Quiz World: ' + title;
            }, pageUrl));
            container.appendChild(cta(test));

            var total = test.questions.length;
            var score = { right: 0, answered: 0 };
            var scoreEl = el('span', { text: '' });
            var resultBox = el('div', { className: 'pt-result', 'aria-live': 'polite' });
            var onAnswered = function () {
                if (score.answered !== total) return;
                resultBox.textContent = '';
                resultBox.appendChild(el('h2', { text: 'You scored ' + score.right + ' / ' + total }));
                resultBox.appendChild(el('p', { text: 'Send it to a friend and see who knows more.' }));
                resultBox.appendChild(shareBar(function () {
                    return 'I scored ' + score.right + '/' + total + ' on "' + title + '" on Quiz World. Can you beat me?';
                }, pageUrl));
            };
            test.questions.forEach(function (q, index) {
                container.appendChild(renderQuestion(q, index, test.answersAvailable, score, scoreEl, total, onAnswered));
            });
            container.appendChild(resultBox);
            if (test.answersAvailable) {
                scoreEl.textContent = 'Score: 0 / ' + test.questions.length;
                container.appendChild(el('div', { className: 'pt-score', 'aria-live': 'polite' }, [scoreEl]));
            }
            container.appendChild(cta(test));
        }).catch(function () {
            showStatus(container, 'Could not load this quiz right now. The server may be waking up, so please try again in a minute.');
        });
    }

    function setRobots(value) {
        var robots = document.querySelector('meta[name="robots"]');
        if (robots) robots.setAttribute('content', value);
    }

    function addJsonLd(test, title, description) {
        var data = {
            '@context': 'https://schema.org',
            '@type': 'Quiz',
            name: title,
            description: description,
            about: { '@type': 'Thing', name: decode(test.subject) },
            educationalLevel: 'beginner',
            url: SITE_URL + '/test.html?id=' + test.id
        };
        var script = document.createElement('script');
        script.type = 'application/ld+json';
        script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
        document.head.appendChild(script);
    }

    // Share buttons: WhatsApp (most used for sharing in India), the phone's own share sheet
    // where the browser has one, and copy link. getText is called on click so a share after
    // the last answer carries the final score.
    function shareBar(getText, url) {
        var status = el('span', { className: 'pt-share-status', role: 'status' });
        var whatsapp = el('button', { type: 'button', className: 'pt-btn pt-share-wa', text: 'Share on WhatsApp' });
        whatsapp.addEventListener('click', function () {
            window.open('https://wa.me/?text=' + encodeURIComponent(getText() + ' ' + url), '_blank', 'noopener');
        });
        var copy = el('button', { type: 'button', className: 'pt-btn secondary', text: 'Copy link' });
        copy.addEventListener('click', function () {
            var done = function () { status.textContent = 'Link copied'; };
            var fail = function () { status.textContent = url; };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(done, fail);
            } else {
                fail();
            }
        });
        var children = [whatsapp];
        if (navigator.share) {
            var more = el('button', { type: 'button', className: 'pt-btn secondary', text: 'Share' });
            more.addEventListener('click', function () {
                navigator.share({ title: document.title, text: getText(), url: url }).catch(function () {});
            });
            children.push(more);
        }
        children.push(copy, status);
        return el('div', { className: 'pt-share' }, children);
    }

    function cta(test) {
        var text = test.status === 'completed'
            ? 'Like this quiz? Sign up free to make your own tests, share a join code and see a live leaderboard.'
            : 'Sign up free to take this quiz for real, get your score on the leaderboard and create your own tests.';
        return el('div', { className: 'pt-cta' }, [
            el('p', { text: text }),
            el('a', { className: 'pt-btn', href: 'signup.html', text: 'Sign up free' }),
            el('span', { text: ' ' }),
            el('a', { className: 'pt-btn secondary', href: 'login.html', text: 'Log in' })
        ]);
    }

    function renderQuestion(q, index, answersAvailable, score, scoreEl, total, onAnswered) {
        var box = el('section', { className: 'pt-card pt-question' });
        box.appendChild(el('h3', { text: 'Q' + (index + 1) + '. ' + String(q.question || '') }));
        var list = el('ul', { className: 'pt-options' });
        var buttons = [];
        (q.options || []).forEach(function (option, optIndex) {
            var button = el('button', { type: 'button', className: 'pt-option', text: String(option || '') });
            if (!answersAvailable) {
                button.disabled = true;
                button.classList.add('is-preview');
            } else {
                button.addEventListener('click', function () {
                    buttons.forEach(function (b) { b.disabled = true; });
                    var right = optIndex === q.correctAnswer;
                    button.classList.add(right ? 'is-right' : 'is-wrong');
                    if (!right && buttons[q.correctAnswer]) buttons[q.correctAnswer].classList.add('is-right');
                    score.answered += 1;
                    if (right) score.right += 1;
                    scoreEl.textContent = 'Score: ' + score.right + ' / ' + total;
                    if (q.explanation) box.appendChild(el('p', { className: 'pt-explanation', text: String(q.explanation) }));
                    if (onAnswered) onAnswered();
                });
            }
            buttons.push(button);
            list.appendChild(el('li', {}, [button]));
        });
        box.appendChild(list);
        return box;
    }

    window.QuizWorldPublic = { renderList: renderList, renderTest: renderTest };
})();
