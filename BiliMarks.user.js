// ==UserScript==
// @name         B站游戏跟跑书签助手
// @namespace    local.bilimarks
// @version      3.0.3
// @description  多游戏跟跑管理、自动识别游戏、首页续跑、独立分P书签
// @match        https://www.bilibili.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_listValues
// @grant        GM_xmlhttpRequest
// @connect      api.bilibili.com
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    const PREFIX = 'bm3:';

    let video = null;
    let currentKey = '';
    let currentGame = '';
    let archived = false;
    let expanded = '';
    let timer;
    let lastDuration = 0;
    let lastRoute = '';

    // =========================
    // 游戏识别数据库
    // =========================

    const games = {
        '原神': ['原神', 'Genshin Impact'],
        '鸣潮': ['鸣潮', 'Wuthering Waves'],
        '蓝色星原': ['蓝色星原', '蓝色星原旅谣'],
        '异环': ['异环', 'NTE'],
        '白银之城': ['白银之城'],
        '明日方舟终末地': ['终末地', 'Endfield'],
        '明日方舟': ['明日方舟', 'Arknights'],
        '崩坏星穹铁道': ['星穹铁道', '崩铁', '星铁'],
        '绝区零': ['绝区零'],
        '崩坏3': ['崩坏3'],
        '无限暖暖': ['无限暖暖'],
        '幻塔': ['幻塔'],
        '燕云十六声': ['燕云十六声', '燕云16声'],
        '逆水寒': ['逆水寒'],
        '剑网3': ['剑网3'],
        '战双帕弥什': ['战双帕弥什'],
        '尘白禁区': ['尘白禁区'],
        '碧蓝航线': ['碧蓝航线'],
        '流放之路2': ['流放之路2', 'POE2', '流放之路降临'],
        '魔兽世界': ['魔兽世界'],
        '艾尔登法环': ['艾尔登法环', '老头环'],
        '黑神话悟空': ['黑神话悟空', '黑神话：悟空'],
        '塞尔达传说': ['塞尔达', '王国之泪', '旷野之息'],
        '我的世界': ['我的世界', 'Minecraft'],
        '星露谷物语': ['星露谷物语'],
        '空洞骑士丝之歌': ['丝之歌'],
        '空洞骑士': ['空洞骑士'],
        '赛博朋克2077': ['赛博朋克2077'],
        '博德之门3': ['博德之门3'],
        '怪物猎人荒野': ['怪物猎人荒野', '怪猎荒野'],
        '荒野大镖客2': ['荒野大镖客2'],
        '最终幻想14': ['最终幻想14', 'FF14'],
        '三角洲行动': ['三角洲行动'],
        '英雄联盟': ['英雄联盟'],
        '绝地求生': ['绝地求生'],
        '星痕共鸣': ['星痕共鸣'],
        '洛克王国世界': ['洛克王国世界', '洛克王国：世界'],
        '七日世界': ['七日世界'],
        '剑星': ['剑星'],
        '光与影33号远征队': ['33号远征队'],
        '地平线': ['地平线西之绝境', '零之曙光'],
        '刺客信条': ['刺客信条'],
        '幻兽帕鲁': ['幻兽帕鲁'],
        '双人成行': ['双人成行'],
        '帕斯卡契约': ['帕斯卡契约'],
        '归龙潮': ['归龙潮'],
        '二重螺旋': ['二重螺旋'],
        '望月': ['望月'],
        '无限大': ['无限大', 'Ananta']
    };

    const gameColors = {
        '原神': '#b87c09',
        '鸣潮': '#009879',
        '蓝色星原': '#3985eb',
        '异环': '#9855da',
        '白银之城': '#627c98',
        '明日方舟': '#485362',
        '明日方舟终末地': '#b19600',
        '崩坏星穹铁道': '#7549cc',
        '绝区零': '#e16a19',
        '未分类': '#888888'
    };

    // =========================
    // 基础工具
    // =========================

    function format(t) {
        t = Math.floor(Number(t) || 0);

        return [
            Math.floor(t / 3600),
            Math.floor(t / 60) % 60,
            t % 60
        ].map(n => String(n).padStart(2, '0')).join(':');
    }

    function escapeHTML(s) {
        return String(s ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    }

    function normalize(s) {
        return String(s || '')
            .toLowerCase()
            .replace(/[\s·：:，,。\-_/#【】]/g, '');
    }

    function detectGame(tags, title) {

        function findGame(text) {
            const s = normalize(text);

            for (const [name, aliases] of Object.entries(games)) {
                if (aliases.some(a => {
                    if (a === 'NTE') {
                        return /\bNTE\b/i.test(text);
                    }
                    return s.includes(normalize(a));
                })) {
                    return name;
                }
            }

            return '';
        }

        const results = [...new Set(
            tags.map(findGame).filter(Boolean)
        )];

        const titleGame = findGame(title);

        if (results.length === 1) return results[0];

        if (results.length > 1) {
            return results.includes(titleGame)
                ? titleGame
                : '未分类';
        }

        return titleGame || '未分类';
    }

    function validKey(k) {
        return /^(BV[a-zA-Z0-9]+|av\d+):[1-9]\d{0,5}$/.test(k);
    }

    function getKey(url = location.href) {
        try {
            const u = new URL(url);

            if (
                u.origin !== 'https://www.bilibili.com' ||
                !u.pathname.startsWith('/video/')
            ) return '';

            const id = u.pathname.split('/')[2];
            const p = Number(u.searchParams.get('p')) || 1;
            const k = id + ':' + p;

            return validKey(k) ? k : '';
        } catch {
            return '';
        }
    }

    function emptyRecord(k) {
        return {
            k,
            title: '',
            author: '',
            part: '',
            cover: '',
            game: '未分类',
            manual: '',
            tags: [],
            marks: [],
            t: 0,
            d: 0,
            date: 0,
            pin: false,
            done: false
        };
    }

    function getRecord(k) {
        return GM_getValue(PREFIX + k, null);
    }

    function saveRecord(r) {
        GM_setValue(PREFIX + r.k, r);
    }

    function getRecords() {
        return GM_listValues()
            .filter(k =>
                k.startsWith(PREFIX) &&
                validKey(k.slice(PREFIX.length))
            )
            .map(k => GM_getValue(k, null))
            .filter(r => r && r.marks && r.marks.length)
            .sort((a, b) =>
                Number(b.pin) - Number(a.pin) ||
                b.date - a.date
            );
    }

    function gameName(r) {
        return r.manual || r.game || '未分类';
    }

    function safeCover(url) {
        try {
            const u = new URL(url, 'https://www.bilibili.com');

            if (
                /(^|\.)hdslb\.com$/i.test(u.hostname) &&
                /^https?:$/.test(u.protocol)
            ) {
                return 'https://' + u.hostname + u.pathname;
            }
        } catch {}

        return '';
    }

    // =========================
    // 迁移旧版书签
    // =========================

    function migrate() {

        if (GM_getValue('bm3Migrated', false)) return;

        const keys = GM_listValues();

        for (const oldKey of keys) {

            const match = oldKey.match(
                /^bookmark_([^_]+)_(\d+)$/
            );

            const k = match
                ? match[1] + ':' + match[2]
                : oldKey;

            if (!validKey(k) || getRecord(k)) continue;

            const old = GM_getValue(oldKey, []);

            if (!Array.isArray(old)) continue;

            const r = emptyRecord(k);

            old.forEach(m => {

                const t = m?.time ?? m?.t;

                if (!Number.isFinite(t) || t < 0) return;

                r.marks.push({
                    t: Math.floor(t),
                    name: String(m.name || m.note || '')
                });
            });

            if (r.marks.length) {

                r.marks.sort((a, b) => a.t - b.t);

                r.t = r.marks[r.marks.length - 1].t;

                saveRecord(r);
            }
        }

        const last = GM_getValue('lastFollow', null);

        if (last && last.url) {

            const k = getKey(last.url);

            if (k && Number.isFinite(last.time)) {

                const r = getRecord(k) || emptyRecord(k);

                r.title = String(last.title || '');
                r.t = Math.floor(last.time);
                r.date = Number(last.date) || 0;

                if (!r.marks.some(m => m.t === r.t)) {
                    r.marks.push({t: r.t, name: ''});
                }

                r.marks.sort((a, b) => a.t - b.t);

                saveRecord(r);
            }
        }

        GM_setValue('bm3Migrated', true);
    }

    migrate();

    // =========================
    // B站视频信息与TAG
    // =========================

    function requestAPI(path, id) {

        return new Promise(resolve => {

            const param = id.startsWith('BV')
                ? 'bvid=' + id
                : 'aid=' + id.slice(2);

            GM_xmlhttpRequest({
                method: 'GET',
                anonymous: true,
                timeout: 8000,

                url:
                    'https://api.bilibili.com/x/web-interface/view' +
                    path + '?' + param,

                onload(response) {
                    try {
                        const json = JSON.parse(
                            response.responseText
                        );

                        resolve(json.code === 0
                            ? json.data
                            : null);
                    } catch {
                        resolve(null);
                    }
                },

                onerror: () => resolve(null),
                ontimeout: () => resolve(null),
                onabort: () => resolve(null)
            });
        });
    }

    const requested = new Set();

    async function fetchInfo(k, force = false) {

        const id = k.split(':')[0];

        if (!force && requested.has(id)) return;

        requested.add(id);

        const [info, tags] = await Promise.all([
            requestAPI('', id),
            requestAPI('/detail/tag', id)
        ]);

        const tagNames = Array.isArray(tags)
            ? tags.map(t => t.tag_name).filter(Boolean)
            : [];

        const records = getRecords().filter(
            r => r.k.startsWith(id + ':')
        );

        for (const r of records) {

            const p = Number(r.k.split(':')[1]);

            if (info) {

                r.title = info.title || r.title;
                r.author = info.owner?.name || r.author;
                r.cover = safeCover(info.pic) || r.cover;

                const page = info.pages?.find(
                    x => x.page === p
                );

                if (page) {
                    r.part = page.part || '';
                    r.d = r.d || page.duration || 0;
                }
            }

            if (tagNames.length) {
                r.tags = tagNames;
            }

            r.game = detectGame(r.tags, r.title);

            if (info || tagNames.length) {
                r.checked = Date.now();
            }

            saveRecord(r);
        }

        refresh();

        if (force) {
            notify(
                info || tagNames.length
                    ? '视频信息已更新'
                    : '暂时无法获取信息，进度已保留'
            );
        }
    }

    function readPageInfo(r) {

        const title = document.querySelector(
            'h1.video-title, h1'
        );

        const author = document.querySelector(
            '.up-name, .up-info-container .username'
        );

        const cover = document.querySelector(
            'meta[property="og:image"]'
        );

        r.title = title?.textContent.trim() ||
            r.title ||
            document.title.split('_哔哩哔哩')[0];

        r.author = author?.textContent.trim() || r.author;

        r.cover = safeCover(cover?.content) || r.cover;

        const tags = Array.from(
            document.querySelectorAll(
                '.video-tag-container .tag-link,' +
                '.video-tag-container .tag,' +
                '.tag-panel .tag-link,' +
                '.video-tags a'
            )
        ).map(x => x.textContent.trim()).filter(Boolean);

        if (tags.length) {
            r.tags = [...new Set(tags)];
        }

        r.game = detectGame(r.tags, r.title);
    }

    // =========================
    // UI界面
    // =========================

    const host = document.createElement('div');

    host.id = 'bili-follow-v3';

    const ui = host.attachShadow({mode: 'open'});

    ui.innerHTML = `
    <style>

        :host {
            all:initial;
            position:fixed;
            display:block;
            inset:0;
            pointer-events:none;
            z-index:2147483600;
            font:14px/1.6 "Microsoft YaHei",Arial,sans-serif;
            color:#25324a;
        }

        * {
            box-sizing:border-box;
        }

        button,input,section {
            pointer-events:auto;
            font:inherit;
        }

        button {
            background:#edf3fa;
            color:#40516c;
            border:none;
            padding:7px 11px;
            border-radius:8px;
            cursor:pointer;
            transition:all .18s;
            white-space:nowrap;
        }

        button:hover {
            background:#dbeefa;
            color:#008ac5;
        }

        .blue,.active {
            background:#009fda;
            color:white;
            font-weight:bold;
        }

        .blue:hover,.active:hover {
            color:white;
            background:#0085bd;
        }

        #hideHome {
            position:absolute;
            bottom:84px;
            right:42px;
            padding:4px 8px;
            background:#182437cc;
            color:white;
        }
        #hideHome:hover,#hideVideo:hover { background:#007ec2; }
        #hideVideo { background:#182437cc; color:white; }
        :host([data-muted]) #rail { display:none!important; }

        #home {
            position:absolute;
            right:80px;
            bottom:70px;
            padding:15px 24px;
            font-size:16px;
            color:white;
            font-weight:bold;
            border-radius:30px;
            background:linear-gradient(
                135deg,#00b5ee,#007ec2
            );
            box-shadow:0 6px 22px #009bdd55;
        }

        #home:hover {
            transform:translateY(-4px);
            box-shadow:0 9px 26px #009bdd77;
        }

        section {
            position:absolute;
            background:white;
            border:1px solid #dfe7f0;
            box-shadow:0 15px 60px #122b5038;
            border-radius:18px;
            overflow:auto;
            overscroll-behavior:contain;
            padding:18px;
        }

        #hub {
            width:min(620px,94vw);
            max-height:calc(100vh - 165px);
            right:min(5vw,80px);
            bottom:135px;
        }

        .flex {
            display:flex;
            align-items:center;
            gap:7px;
            flex-wrap:wrap;
        }

        .grow {
            flex:1;
            min-width:0;
        }

        .heading {
            font-size:20px;
            font-weight:bold;
        }

        input {
            width:100%;
            padding:11px 14px;
            border:1px solid #dce5ef;
            border-radius:10px;
            outline:none;
            margin:14px 0;
            color:#25324a;
            background:#f6f9fc;
        }

        input:focus {
            border-color:#00aeec;
        }

        #filters {
            margin-bottom:10px;
        }

        #filters button {
            border-radius:18px;
            padding:6px 12px;
            font-size:13px;
        }

        article {
            border-top:1px solid #e4ebf2;
            padding:15px 0 6px;
            margin-top:12px;
            overflow-wrap:anywhere;
        }

        img {
            width:110px;
            height:70px;
            border-radius:9px;
            object-fit:cover;
            background:#edf3fa;
        }

        strong {
            display:block;
            font-size:15px;
            color:#192a43;
            margin:5px 0;
        }

        small {
            color:#8290a5;
            font-size:12px;
        }

        .badge {
            display:inline-block;
            color:white;
            font-size:12px;
            font-weight:bold;
            border-radius:6px;
            padding:3px 9px;
        }

        progress {
            display:block;
            width:100%;
            height:7px;
            accent-color:#00aeec;
            margin:12px 0;
        }

        .time {
            color:#009bd6;
            font-weight:bold;
            font-size:14px;
        }

        .actions button {
            font-size:12px;
            padding:6px 9px;
        }

        .danger {
            color:#e34d66;
        }

        .danger:hover {
            color:white;
            background:#e34d66;
        }

        .more {
            padding:10px;
            margin-top:12px;
            background:#f6f9fd;
            border-radius:12px;
        }

        .empty {
            color:#8290a5;
            padding:35px 10px;
            text-align:center;
        }

        #controls {
            position:absolute;
            top:12%;
            right:14px;
        }

        #controls button {
            padding:8px 13px;
            box-shadow:0 2px 10px #0002;
        }

        #toggle {
            background:#182437dd;
            color:white;
        }

        #book {
            right:14px;
            top:calc(12% + 48px);
            width:min(400px,92%);
            max-height:65%;
            padding:13px;
        }

        .mark {
            margin:7px 0;
            flex-wrap:nowrap;
        }

        .mark button {
            font-size:12px;
        }

        .mark .grow {
            white-space:normal;
            text-align:left;
            overflow-wrap:anywhere;
        }

        #rail {
            position:absolute;
            bottom:53px;
            left:16px;
            right:16px;
            height:3px;
            background:#ffffff44;
        }

        #rail button {
            position:absolute;
            top:50%;
            transform:translate(-50%,-50%);
            width:12px;
            height:12px;
            border-radius:50%;
            padding:0;
            background:#ff981b;
            border:2px solid white;
            box-shadow:0 0 5px #0007;
        }

        #rail button:hover {
            background:#00aeec;
            width:17px;
            height:17px;
        }

        #toast {
            position:absolute;
            top:28%;
            left:50%;
            transform:translateX(-50%);
            background:#142139ed;
            color:white;
            font-size:16px;
            padding:14px 24px;
            border-radius:12px;
            box-shadow:0 4px 16px #0003;
        }

        [hidden] {
            display:none!important;
        }

        ::-webkit-scrollbar {
            width:6px;
        }

        ::-webkit-scrollbar-thumb {
            background:#ccd7e4;
            border-radius:10px;
        }

    </style>

    <button id="home" hidden>
        ▶ 继续跟跑
    </button>

    <button hidden id="hideHome" title="隐藏首页入口（Alt+H 恢复）" aria-label="隐藏首页入口">✕</button>
    <section id="hub" hidden>

        <div class="flex">

            <div class="heading grow">
                跟跑中心
            </div>

            <button id="archive">已完成</button>
            <button id="out">导出</button>
            <button id="in">导入</button>
            <button id="close">✕</button>

        </div>

        <input id="file" type="file" accept=".json" hidden>

        <input
            id="search"
            placeholder="搜索游戏、视频标题、UP主或书签备注"
        >

        <div id="filters" class="flex"></div>

        <div id="cards"></div>

    </section>

    <div id="controls" hidden>

        <button id="add" class="blue">
            ＋ 标记
        </button>

        <button id="toggle">
            书签
        </button>

        <button id="hideVideo" title="隐藏播放页工具（Alt+H 恢复）">隐藏</button>
    </div>

    <section id="book" hidden></section>

    <div id="rail" hidden></div>

    <div id="toast" hidden></div>
    `;

    const $ = id => ui.getElementById(id);

    // Keep the tab outside transformed or clipped video containers.
    const edge = document.createElement('div');
    edge.id = 'bm-follow-edge';
    const root = edge.attachShadow({mode:'open'});
    root.innerHTML = `
        <style>
        :host {
            all:initial; position:fixed; right:0; z-index:2147483640;
            display:block; width:30px; height:min(84px,100vh);
        }
        :host([hidden]) {display:none!important}
        button {
            display:flex; align-items:center; justify-content:center;
            flex-direction:column; gap:3px; width:100%; height:100%;
            background:#087ca9; color:white; border:0; padding:0;
            border-radius:14px 0 0 14px; opacity:.8;
            box-shadow:0 2px 10px #00243d44; cursor:pointer;
            font:bold 14px/1.25 "Microsoft YaHei",sans-serif;
            touch-action:none; user-select:none;
        }
        button:hover,button:focus-visible {opacity:1;background:#009fda}
        button:active {cursor:grabbing}
        span {writing-mode:vertical-rl;letter-spacing:3px}
        i {width:13px;height:3px;border-block:2px solid #b9eeff;cursor:grab}
        </style>
        <button title="点击恢复跟跑助手，按住上下拖动" aria-label="恢复跟跑助手">
            <i></i><span>跟跑</span>
        </button>`;
    const tab = root.querySelector('button');
    let drag = null, moved = false;
    const edgeKey = () => location.pathname === '/' ? 'bmEdgeHome' : 'bmEdgeVideo';
    const clamp = n => Math.max(0, Math.min(1, n));
    function placeTab(ratio) {
        const v = Number.isFinite(ratio) ? clamp(ratio) : 0.6;
        edge.style.top = (100 * v) + '%';
        edge.style.transform = 'translateY(-' + (100 * v) + '%)';
    }
    function mountTab() {
        const parent = document.fullscreenElement || document.body;
        if (edge.parentNode !== parent) parent.appendChild(edge);
    }
    document.addEventListener('fullscreenchange', mountTab);
    tab.onpointerdown = e => {
        if (!e.isPrimary || e.button !== 0) return;
        moved = false;
        drag = {id:e.pointerId, y:e.clientY, top:edge.getBoundingClientRect().top, key:edgeKey()};
        tab.setPointerCapture(e.pointerId);
    };
    tab.onpointermove = e => {
        if (!drag || drag.id !== e.pointerId) return;
        const dy = e.clientY - drag.y;
        if (!moved && Math.abs(dy) < 5) return;
        moved = true;
        drag.ratio = clamp((drag.top + dy) / Math.max(1, innerHeight - edge.offsetHeight));
        placeTab(drag.ratio);
    };
    tab.onpointerup = e => {
        if (drag?.id !== e.pointerId) return;
        if (moved) GM_setValue(drag.key, drag.ratio);
        drag = null;
    };
    tab.onlostpointercapture = () => {
        if (drag) placeTab(GM_getValue(edgeKey(), 0.6));
        drag = null;
    };
    tab.onclick = e => {
        e.stopPropagation();
        if (!moved || !e.detail) toggleVisibility();
        moved = false;
    };

    function applyVisibility() {
        const home = location.pathname === '/';
        const muted = GM_getValue(home ? 'bmHideHome' : 'bmHideVideo', false);
        edge.hidden = !muted || (!home && !getKey());
        mountTab();
        if (!edge.hidden && !drag) placeTab(GM_getValue(edgeKey(), 0.6));
        host.toggleAttribute('data-muted', muted);
        $('home').hidden = $('hideHome').hidden = !home || muted;
        $('controls').hidden = !video || muted;
        if (muted) {
            $('hub').hidden = $('book').hidden = true;
        }
    }

    function toggleVisibility() {
        const home = location.pathname === '/';
        if (!home && !getKey()) return;
        const key = home ? 'bmHideHome' : 'bmHideVideo';
        const hide = !GM_getValue(key, false);
        GM_setValue(key, hide);
        applyVisibility();
        notify(hide ? '已收至右侧，点击恢复，按住可上下拖动' : '跟跑助手已显示');
    }

    $('hideHome').onclick = $('hideVideo').onclick = toggleVisibility;
    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('显示 / 隐藏当前页跟跑助手 (Alt+H)', toggleVisibility);
    }

    function notify(text) {

        $('toast').textContent = text;
        $('toast').hidden = false;

        clearTimeout(timer);

        timer = setTimeout(() => {
            $('toast').hidden = true;
        }, 2000);
    }

    function button(action, text, value = '', cls = '') {

        return `
            <button
                class="${cls}"
                data-action="${action}"
                data-value="${escapeHTML(value)}"
            >${escapeHTML(text)}</button>
        `;
    }

    function badge(game) {

        let color = Object.prototype.hasOwnProperty.call(
            gameColors, game
        ) ? gameColors[game] : '';

        if (!color) {

            let h = 0;

            for (const c of game) {
                h = (h * 31 + c.codePointAt(0)) % 360;
            }

            color = 'hsl(' + h + ',55%,40%)';
        }

        return `
            <span class="badge"
                style="background:${color}">
                ${escapeHTML(game)}
            </span>
        `;
    }

    // =========================
    // 书签列表
    // =========================

    function markList(r) {

        return r.marks.map(m => `

            <div class="flex mark">

                ${button(
                    'jump',
                    (r.t === m.t ? '● ' : '') +
                    format(m.t) + ' ' + m.name,
                    m.t,
                    'grow'
                )}

                ${button('set', '设续跑', m.t)}

                ${button('note', '备注', m.t)}

                ${button('delete', '×', m.t, 'danger')}

            </div>

        `).join('');
    }

    // =========================
    // 首页视频卡片
    // =========================

    function videoCard(r) {

        const [id, p] = r.k.split(':');

        const percent = r.d
            ? Math.min(100, Math.floor(r.t / r.d * 100))
            : 0;

        const date = r.date
            ? new Date(r.date).toLocaleString('zh-CN', {
                hour12: false
            })
            : '旧版记录';

        const cover = safeCover(r.cover);

        return `

        <article data-key="${r.k}">

            <div class="flex">

                ${cover ? `
                    <img
                        src="${escapeHTML(cover)}"
                        referrerpolicy="no-referrer"
                        loading="lazy"
                    >
                ` : ''}

                <div class="grow">

                    ${badge(gameName(r))}

                    <small>
                        ${r.pin ? '📌 置顶 · ' : ''}
                        P${p}
                        ${escapeHTML(r.part)}
                    </small>

                    <strong>
                        ${escapeHTML(r.title || id)}
                    </strong>

                    <small>
                        ${escapeHTML(r.author)}
                        · ${escapeHTML(date)}
                    </small>

                </div>

                ${button('resume', '▶ 继续', '', 'blue')}

            </div>

            <progress
                value="${percent}"
                max="100"
            ></progress>

            <div class="flex actions">

                <span class="grow time">
                    ${format(r.t)}
                    ${r.d ? ' · ' + percent + '%' : ''}
                </span>

                ${button('expand', '书签 ' + r.marks.length)}

                ${button('game', '改游戏')}

                ${button('pin', r.pin ? '取消置顶' : '置顶')}

                ${button('done', r.done ? '恢复' : '完成')}

                ${button(
                    'more',
                    expanded === r.k ? '收起' : '更多'
                )}

            </div>

            ${expanded === r.k ? `

                <div class="more">

                    <small>
                        视频标签：
                        ${escapeHTML(
                            r.tags.join(' / ') || '暂未获取'
                        )}
                    </small>

                    <div class="flex" style="margin:10px 0">

                        ${button('sync', '刷新信息')}

                        ${button(
                            'remove',
                            '删除此分P记录',
                            '',
                            'danger'
                        )}

                    </div>

                    ${markList(r)}

                </div>

            ` : ''}

        </article>

        `;
    }

    // =========================
    // 刷新全部界面
    // =========================

    function refresh() {

        if (currentKey && video) {

            const r = getRecord(currentKey)
                || emptyRecord(currentKey);

            $('toggle').textContent =
                '书签 ' + r.marks.length;

            $('book').innerHTML = `

                <div data-key="${currentKey}">

                    ${badge(gameName(r))}

                    ${button('game', '改游戏')}

                    <small>● 当前续跑点</small>

                    ${markList(r) || `
                        <div class="empty">
                            按 Alt+B 添加书签
                        </div>
                    `}

                </div>
            `;

            const d = video.duration;

            $('rail').hidden =
                !r.marks.length ||
                !Number.isFinite(d) ||
                !d;

            $('rail').innerHTML = $('rail').hidden
                ? ''
                : r.marks.map(m => `

                    <button
                        data-action="jump"
                        data-value="${m.t}"
                        style="left:${Math.min(
                            100, m.t / d * 100
                        )}%"
                        title="${format(m.t)}
                        ${escapeHTML(m.name)}"
                    ></button>

                `).join('');
        }

        if (location.pathname !== '/') return;

        const all = getRecords();

        const ongoing = all.filter(r => !r.done);

        $('home').textContent =
            '▶ 继续跟跑（' + ongoing.length + '）';

        if ($('hub').hidden) return;

        $('archive').textContent = archived
            ? '返回跟跑'
            : '已完成 ' + (all.length - ongoing.length);

        const records = all.filter(
            r => r.done === archived
        );

        const categories = [
            ...new Set(records.map(gameName))
        ];

        if (!categories.includes(currentGame)) {
            currentGame = '';
        }

        $('filters').innerHTML = [
            '',
            ...categories
        ].map(g => {

            const count = records.filter(
                r => !g || gameName(r) === g
            ).length;

            return button(
                'filter',
                (g || '全部') + ' ' + count,
                g,
                currentGame === g ? 'active' : ''
            );

        }).join('');

        const query = $('search')
            .value.trim().toLowerCase();

        const filtered = records.filter(r => {

            if (
                currentGame &&
                gameName(r) !== currentGame
            ) return false;

            const text = [
                gameName(r),
                r.title,
                r.author,
                r.part,
                r.k,
                ...r.marks.map(m => m.name)
            ].join(' ').toLowerCase();

            return text.includes(query);
        });

        $('cards').innerHTML = filtered.length
            ? filtered.map(videoCard).join('')
            : `
                <div class="empty">
                    ${all.length
                        ? '暂无匹配记录'
                        : '打开游戏攻略视频，按 Alt+B 添加跟跑记录'}
                </div>
            `;
    }

    // =========================
    // 添加当前视频书签
    // =========================

    function addMark() {

        init();

        if (
            !currentKey ||
            !video ||
            !Number.isFinite(video.duration) ||
            !video.duration
        ) {
            notify('请等待视频加载完成');
            return;
        }

        const r = getRecord(currentKey)
            || emptyRecord(currentKey);

        const t = Math.floor(video.currentTime);

        readPageInfo(r);

        if (!r.marks.some(m => m.t === t)) {

            r.marks.push({
                t,
                name: ''
            });
        }

        r.marks.sort((a, b) => a.t - b.t);

        r.t = t;
        r.d = video.duration;
        r.date = Date.now();
        r.done = false;

        saveRecord(r);

        refresh();

        notify(
            '✓ 已保存 P' +
            currentKey.split(':')[1] +
            ' · ' + format(t)
        );

        fetchInfo(currentKey);
    }

    // =========================
    // 跳转到指定视频和时间
    // =========================

    function jump(k, t) {

        if (k === currentKey && video) {

            video.currentTime = t;

            $('book').hidden = true;

            notify('已跳转至 ' + format(t));

            return;
        }

        const [id, p] = k.split(':');

        location.href =
            'https://www.bilibili.com/video/' +
            id +
            '/?p=' + p +
            '&t=' + t +
            '&bm3=' + t;
    }

    // =========================
    // 操作事件
    // =========================

    function handleAction(b) {

        const action = b.dataset.action;
        const value = b.dataset.value;
        const t = Number(value);

        if (action === 'filter') {

            currentGame = value;

            refresh();

            return;
        }

        const k = b.closest('[data-key]')?.dataset.key
            || currentKey;

        if (!validKey(k)) return;

        const r = getRecord(k) || emptyRecord(k);

        const mark = r.marks.find(m => m.t === t);

        switch (action) {

            case 'resume':

                jump(k, r.t);

                return;

            case 'jump':

                jump(k, t);

                return;

            case 'expand':
            case 'more':

                expanded = expanded === k ? '' : k;

                refresh();

                return;

            case 'sync':

                fetchInfo(k, true);

                return;

            case 'pin':

                r.pin = !r.pin;

                break;

            case 'done':

                r.done = !r.done;

                break;

            case 'game': {

                const name = prompt(
                    '输入正确的游戏名称\\n' +
                    '留空恢复自动识别\\n\\n' +
                    '视频标签：' + r.tags.join('、'),
                    gameName(r) === '未分类'
                        ? ''
                        : gameName(r)
                );

                if (name === null) return;

                r.manual = name.trim().slice(0, 40);

                r.game = detectGame(r.tags, r.title);

                break;
            }

            case 'note': {

                if (!mark) return;

                const name = prompt(
                    '输入书签备注，例如第38个宝箱',
                    mark.name
                );

                if (name === null) return;

                mark.name = name.trim().slice(0, 160);

                break;
            }

            case 'set':

                if (!mark) return;

                r.t = t;
                r.date = Date.now();
                r.done = false;

                notify('已设为续跑点 ' + format(t));

                break;

            case 'delete':

                if (!mark) return;

                if (!confirm(
                    '确定删除 ' + format(t) + ' 的书签？' +
                    (r.marks.length === 1
                        ? '\\n这会移除此分P的跟跑记录。'
                        : '')
                )) return;

                r.marks = r.marks.filter(m => m.t !== t);

                if (r.t === t) {

                    r.t = r.marks.length
                        ? r.marks[r.marks.length - 1].t
                        : 0;
                }

                break;

            case 'remove':

                if (!confirm(
                    '确定删除此分P的全部书签？\\n' +
                    '其他分P的记录不会受到影响。'
                )) return;

                GM_setValue(PREFIX + k, null);

                refresh();

                return;

            default:
                return;
        }

        saveRecord(r);

        refresh();
    }

    // =========================
    // 导出备份
    // =========================

    function exportData() {

        const data = {
            format: 'BiliMarks3',
            rows: getRecords()
        };

        const blob = new Blob(
            [JSON.stringify(data, null, 2)],
            {type: 'application/json'}
        );

        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');

        a.href = url;

        a.download =
            'B站跟跑备份-' +
            new Date().toISOString().slice(0, 10) +
            '.json';

        a.click();

        setTimeout(() => {
            URL.revokeObjectURL(url);
        }, 5000);
    }

    // =========================
    // 导入备份
    // =========================

    async function importData(file) {

        if (!file) return;

        try {

            if (file.size > 10000000) throw Error();

            const data = JSON.parse(await file.text());

            if (
                data.format !== 'BiliMarks3' ||
                !Array.isArray(data.rows)
            ) throw Error();

            const records = data.rows.map(x => {

                if (
                    !validKey(x.k) ||
                    !Array.isArray(x.marks) ||
                    !x.marks.length ||
                    x.marks.length > 10000
                ) throw Error();

                const r = emptyRecord(x.k);

                for (const field of [
                    'title',
                    'author',
                    'part',
                    'game',
                    'manual'
                ]) {
                    r[field] = typeof x[field] === 'string'
                        ? x[field].slice(0, 160)
                        : '';
                }

                r.cover = safeCover(x.cover);

                r.tags = Array.isArray(x.tags)
                    ? x.tags.filter(
                        s => typeof s === 'string'
                    ).slice(0, 80)
                    : [];

                r.pin = x.pin === true;
                r.done = x.done === true;

                for (const field of ['t', 'd', 'date']) {

                    if (
                        !Number.isFinite(x[field]) ||
                        x[field] < 0 ||
                        x[field] > 1e14
                    ) throw Error();

                    r[field] = x[field];
                }

                r.marks = x.marks.map(m => {

                    if (
                        !Number.isSafeInteger(m.t) ||
                        m.t < 0 ||
                        m.t > 100000000
                    ) throw Error();

                    return {
                        t: m.t,
                        name: String(m.name || '').slice(0, 160)
                    };
                });

                if (!r.marks.some(m => m.t === r.t)) {
                    throw Error();
                }

                r.marks.sort((a, b) => a.t - b.t);

                return r;
            });

            if (!confirm(
                '确定导入 ' + records.length + ' 条跟跑记录？\\n' +
                '相同分P保留较新的进度，并合并历史书签。'
            )) return;

            for (const r of records) {

                const old = getRecord(r.k);

                if (!old || !old.marks.length) {

                    saveRecord(r);

                    continue;
                }

                const newer = old.date >= r.date ? old : r;
                const older = old.date >= r.date ? r : old;

                const map = new Map(
                    older.marks.map(m => [m.t, m])
                );

                newer.marks.forEach(m => {

                    if (m.name || !map.has(m.t)) {
                        map.set(m.t, m);
                    }
                });

                newer.marks = [...map.values()]
                    .sort((a, b) => a.t - b.t);

                newer.manual =
                    newer.manual || older.manual;

                saveRecord(newer);
            }

            refresh();

            notify('✓ 备份导入成功');

        } catch {

            alert('导入失败，请检查备份文件格式。');
        }
    }

    // =========================
    // 自动补全旧记录信息
    // =========================

    let fetchingOld = false;

    async function fillOldRecords() {

        if (fetchingOld) return;

        fetchingOld = true;

        try {

            for (const r of getRecords()) {

                if ($('hub').hidden) break;

                if (
                    r.checked ||
                    requested.has(r.k.split(':')[0])
                ) continue;

                await fetchInfo(r.k);

                await new Promise(resolve => {
                    setTimeout(resolve, 1000);
                });
            }

        } finally {

            fetchingOld = false;
        }
    }

    // =========================
    // 按钮绑定
    // =========================

    $('home').onclick = () => {

        $('hub').hidden = !$('hub').hidden;

        refresh();

        if (!$('hub').hidden) {
            fillOldRecords();
        }
    };

    $('close').onclick = () => {
        $('hub').hidden = true;
    };

    $('archive').onclick = () => {

        archived = !archived;
        currentGame = '';

        refresh();
    };

    $('search').oninput = refresh;

    $('out').onclick = exportData;

    $('in').onclick = () => {
        $('file').click();
    };

    $('file').onchange = e => {

        importData(e.target.files[0]);

        e.target.value = '';
    };

    $('add').onclick = addMark;

    $('toggle').onclick = () => {

        $('book').hidden = !$('book').hidden;

        refresh();
    };

    ui.addEventListener('click', e => {

        const b = e.target.closest('[data-action]');

        if (b) handleAction(b);
    });

    [
        'mousedown',
        'pointerdown',
        'click',
        'dblclick',
        'wheel'
    ].forEach(type => {

        host.addEventListener(type, e => {
            e.stopPropagation();
        });
    });

    // =========================
    // 快捷键
    // =========================

    window.addEventListener('keydown', e => {

        const target = e.composedPath()[0];
        if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey &&
            e.code === 'KeyH' && !e.repeat &&
            (location.pathname === '/' || getKey()) &&
            !target.isContentEditable && !target.closest?.('input,textarea,select')) {
            e.preventDefault();
            e.stopPropagation();
            toggleVisibility();
            return;
        }
        if (
            !currentKey ||
            e.repeat ||
            e.target.isContentEditable ||
            e.target.closest?.('input,textarea,select')
        ) return;

        if (
            e.altKey &&
            !e.ctrlKey &&
            !e.shiftKey &&
            !e.metaKey &&
            e.code === 'KeyB'
        ) {

            e.preventDefault();
            e.stopPropagation();

            addMark();
        }

    }, true);

    // =========================
    // 初始化播放器和主页
    // =========================

    function init() {

        const k = getKey();

        const route = location.pathname === '/'
            ? 'home'
            : k || 'other';

        const videos = k
            ? Array.from(document.querySelectorAll(
                '#bilibili-player video,' +
                '.bpx-player-container video,' +
                '.bpx-player-video-wrap video'
            ))
            : [];

        const v = videos
            .filter(x =>
                x.clientWidth > 0 &&
                x.clientHeight > 0
            )
            .sort((a, b) =>
                b.clientWidth * b.clientHeight -
                a.clientWidth * a.clientHeight
            )[0] || null;

        const player = v?.closest(
            '.bpx-player-container,#bilibili-player'
        ) || v?.parentElement || document.body;

        const changed =
            route !== lastRoute ||
            v !== video ||
            lastDuration !== (v?.duration || 0) ||
            host.parentElement !== player;

        currentKey = k;
        video = v;
        lastRoute = route;
        lastDuration = v?.duration || 0;

        if (changed) {

            if (
                v &&
                getComputedStyle(player).position === 'static'
            ) {
                player.style.position = 'relative';
            }

            if (host.parentElement !== player) {
                player.appendChild(host);
            }

            host.style.position = v
                ? 'absolute'
                : 'fixed';

            applyVisibility();

            $('hub').hidden = true;
            $('book').hidden = true;
            $('rail').hidden = true;

            refresh();
        }

        if (
            !v ||
            !v.readyState ||
            !Number.isFinite(v.duration) ||
            !v.duration
        ) return;

        // 恢复跟跑时间

        const url = new URL(location.href);

        const resumeTime = url.searchParams.get('bm3');

        if (
            resumeTime !== null &&
            /^\d+$/.test(resumeTime) &&
            Number(resumeTime) <= v.duration
        ) {

            try {

                v.currentTime = Number(resumeTime);

                url.searchParams.delete('bm3');

                history.replaceState(
                    history.state,
                    '',
                    url.href
                );

                notify(
                    '▶ 已恢复跟跑进度 ' +
                    format(Number(resumeTime))
                );

            } catch {}
        }

        // 对齐原生进度条

        const progress = player.querySelector(
            '.bpx-player-progress-wrap,' +
            '.bpx-player-progress'
        );

        if (progress) {

            const r = progress.getBoundingClientRect();
            const box = player.getBoundingClientRect();

            if (
                r.width > 100 &&
                r.top > box.top &&
                r.bottom <= box.bottom
            ) {

                $('rail').style.left =
                    (r.left - box.left) + 'px';

                $('rail').style.right =
                    (box.right - r.right) + 'px';

                $('rail').style.bottom =
                    Math.max(
                        15,
                        box.bottom - r.top + 8
                    ) + 'px';
            }
        }
    }

    // =========================
    // 启动
    // =========================

    init();

    setInterval(init, 800);

    window.addEventListener('focus', () => {
        init();
        applyVisibility();
        refresh();
    });

    document.addEventListener('visibilitychange', () => {

        if (!document.hidden) {
            init();
            refresh();
        }
    });

})();
