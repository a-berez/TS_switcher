'use strict';

const api = (typeof browser !== 'undefined') ? browser : chrome;

let currentHost = '';
let currentPath = '';
let currentTabId = null;
let settings = null;
let lastSwitchKey = '';
let lastCopyKey = '';
let lastFallbackKey = '';
let refreshInFlight = false;
let refreshQueued = false;

document.addEventListener('DOMContentLoaded', async function () {
    settings = await Settings.load();
    buildPreferredSelect();
    document.getElementById('open-options').addEventListener('click', openOptions);
    document.getElementById('preferred-select').addEventListener('change', onPreferredChange);
    bindLiveUpdates();
    await refreshPopup();
});

function openOptions(e) {
    e.preventDefault();
    if (api.runtime.openOptionsPage) {
        api.runtime.openOptionsPage();
    }
}

function bindLiveUpdates() {
    if (api.tabs && api.tabs.onUpdated) {
        api.tabs.onUpdated.addListener(function (tabId, changeInfo) {
            if (currentTabId != null && tabId !== currentTabId) return;
            PopupTheme.invalidate(tabId, changeInfo);
            if (changeInfo.url || changeInfo.status === 'complete' || changeInfo.status === 'loading') {
                queueRefresh();
            }
        });
    }
    if (api.tabs && api.tabs.onActivated) {
        api.tabs.onActivated.addListener(function () {
            PopupTheme.clear();
            queueRefresh();
        });
    }
    if (api.storage && api.storage.onChanged) {
        api.storage.onChanged.addListener(function (changes, area) {
            if (area !== 'local' && area !== 'session') return;
            if (changes[Settings.STORAGE_KEY] || changes[Settings.FALLBACK_SESSION_KEY] || changes[Settings.OWN_COPY_KEY]) {
                queueRefresh();
            }
        });
    }
}

function queueRefresh() {
    if (refreshInFlight) {
        refreshQueued = true;
        return;
    }
    refreshPopup();
}

function buildPreferredSelect() {
    const select = document.getElementById('preferred-select');
    select.innerHTML = '';
    const off = document.createElement('option');
    off.value = 'off';
    off.textContent = 'Выключен';
    select.appendChild(off);
    Sites.TS_HOSTS.forEach(function (host) {
        const opt = document.createElement('option');
        opt.value = host;
        opt.textContent = Sites.HOST_META[host].short + ' (' + host + ')';
        select.appendChild(opt);
    });
}

async function onPreferredChange() {
    const select = document.getElementById('preferred-select');
    const value = select.value;
    if (value !== 'off' && settings.visibleSwitchHosts[value] === false) {
        alert('Сначала включите этот хост в настройках переключения.');
        select.value = settings.preferredTsHost;
        return;
    }
    try {
        settings = await Settings.setPreferredTsHost(value);
        await refreshPopup();
    } catch (error) {
        console.error('Settings error:', error);
        select.value = settings.preferredTsHost;
        alert('Не удалось сохранить настройку. Попробуйте ещё раз.');
    }
}

async function refreshPopup() {
    if (refreshInFlight) {
        refreshQueued = true;
        return;
    }
    refreshInFlight = true;
    try {
        settings = await Settings.load({withOwnCopy: true});

        const select = document.getElementById('preferred-select');
        if (select.value !== settings.preferredTsHost) {
            select.value = settings.preferredTsHost;
        }

        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        const tab = tabs[0];
        if (!tab || !tab.url) {
            PopupTheme.clear();
            return;
        }
        currentTabId = tab.id;
        PopupTheme.update(tab, settings);

        const url = new URL(tab.url);
        const newHost = url.hostname;
        const newPath = url.pathname + url.search + url.hash;
        const hostOrPathChanged = newHost !== currentHost || newPath !== currentPath;

        if (hostOrPathChanged) {
            currentHost = newHost;
            currentPath = newPath;
            applyBodyTheme();
            updateStatus();
        }

        await renderFallbackBanner();
        renderSwitchButtons();
        renderCopyButtons();
    } catch (error) {
        console.error('Init error:', error);
        document.getElementById('current-site').textContent = 'Ошибка загрузки';
    } finally {
        refreshInFlight = false;
        if (refreshQueued) {
            refreshQueued = false;
            refreshPopup();
        }
    }
}

function applyBodyTheme() {
    const supported = Sites.isSupportedHost(currentHost);
    document.body.classList.toggle('disabled-site', !supported);
    document.body.classList.toggle('rating-site', supported && Sites.isRatingHost(currentHost));
}

function updateStatus() {
    const statusElement = document.getElementById('current-site');
    const indicator = document.querySelector('.status-indicator');
    const target = Sites.currentTarget(currentPath, currentHost);
    const config = Sites.HOST_META[target] || { name: 'Неизвестный сайт', color: '#f44336' };
    statusElement.textContent = currentHost === Sites.COMPARISON_HOST
        ? (target === Sites.BATTLE ? 'Битва' : config.name) + ' (' + currentHost + ')' : config.name;
    indicator.style.background = config.color;
}

function visibilityKey(map) {
    return Sites.ALL_TARGETS.map(function (host) {
        return host + ':' + (map[host] === false ? '0' : '1');
    }).join('|');
}

async function renderFallbackBanner() {
    const banner = document.getElementById('fallback-banner');
    let fallback = null;

    if (currentTabId && settings.preferredTsHost === 'off' && settings.fallbackOnError) {
        fallback = await Settings.getFallbackForTab(currentTabId);
    }

    const key = fallback
        ? [currentTabId, fallback.failedHost, fallback.path || '', settings.preferredTsHost, settings.fallbackOnError, visibilityKey(settings.visibleSwitchHosts)].join('|')
        : 'none';

    if (key === lastFallbackKey) {
        return;
    }
    lastFallbackKey = key;

    banner.innerHTML = '';
    banner.classList.add('hidden');
    if (!fallback) {
        return;
    }

    const failedHost = fallback.failedHost;
    const path = fallback.path || currentPath;

    banner.classList.remove('hidden');
    const text = document.createElement('p');
    text.className = 'fallback-text';
    text.textContent = 'Не удалось загрузить ' + failedHost;
    banner.appendChild(text);

    const btnRow = document.createElement('div');
    btnRow.className = 'fallback-buttons';

    Sites.TS_HOSTS.forEach(function (host) {
        if (host === failedHost) return;
        if (settings.visibleSwitchHosts[host] === false) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'switch-btn fallback-btn';
        btn.textContent = Sites.HOST_META[host].short;
        btn.title = host;
        btn.addEventListener('click', function () {
            navigateToHost(host, path);
            Settings.clearFallbackForTab(currentTabId);
            lastFallbackKey = '';
            banner.classList.add('hidden');
        });
        btnRow.appendChild(btn);
    });

    banner.appendChild(btnRow);

    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'fallback-dismiss';
    dismiss.textContent = 'Закрыть';
    dismiss.addEventListener('click', function () {
        Settings.clearFallbackForTab(currentTabId);
        lastFallbackKey = '';
        banner.classList.add('hidden');
    });
    banner.appendChild(dismiss);
}

function renderSwitchButtons() {
    const key = [
        currentHost,
        currentPath,
        visibilityKey(settings.visibleSwitchHosts)
    ].join('|');

    if (key === lastSwitchKey) {
        return;
    }
    lastSwitchKey = key;

    const tsSection = document.getElementById('switch-ts-section');
    const ratingSection = document.getElementById('switch-rating-section');
    const tsContainer = document.getElementById('switch-ts-buttons');
    const ratingContainer = document.getElementById('switch-rating-buttons');
    const comparison = document.getElementById('switch-comparison');
    tsContainer.innerHTML = '';
    ratingContainer.innerHTML = '';
    comparison.innerHTML = '';

    if (!Sites.isSupportedHost(currentHost)) {
        tsSection.classList.add('hidden');
        ratingSection.classList.add('hidden');
        return;
    }

    let a2Count = 0;
    const current = Sites.currentTarget(currentPath, currentHost);
    Sites.ALL_TARGETS.forEach(function (target) {
        if (target === current || settings.visibleSwitchHosts[target] === false) return;
        if (!Sites.hasExactPath(currentPath, currentHost, target)) return;
        const ts = Sites.isTsHost(target);
        const row = ts ? tsContainer : Sites.COMPARISON_TARGETS.includes(target) ? comparison : ratingContainer;
        row.appendChild(createSwitchButton(target, !ts));
        if (Sites.isA2Host(target)) a2Count++;
    });

    ratingContainer.style.setProperty('--a2-span', String(6 / Math.max(a2Count, 1)));
    comparison.classList.toggle('hidden', comparison.children.length === 0);
    tsSection.classList.toggle('hidden', tsContainer.children.length === 0);
    ratingSection.classList.toggle('hidden', ratingContainer.children.length + comparison.children.length === 0);
}

const SWITCH_ICONS = {
    trophy: '<path d="M7 3h10v6a5 5 0 0 1-10 0ZM7 5H3v1a5 5 0 0 0 5 5m9-6h4v1a5 5 0 0 1-5 5m-4 3v4m-4 3h8m-7 0 1-3h4l1 3"/>',
    mirror: '<ellipse cx="12" cy="9.5" rx="6.8" ry="7.9"/><path d="M12 17.5V21m-4 1h8"/>',
    podium: '<path d="M3 19V10H9V5H15V13H21V19ZM9 10V19M15 13V19"/>',
    tiles: `<rect x="3" y="3" width="7" height="7" rx="1.25"/>
            <rect x="14" y="3" width="7" height="7" rx="1.25"/>
            <rect x="3" y="14" width="7" height="7" rx="1.25"/>
            <rect x="14" y="14" width="7" height="7" rx="1.25"/>`,
    swords: '<path d="m14 8 5-5 2-.3-.3 3L15.5 11M9 14l-3.5 3.5M3 21l3-3m-3-3 6 6M16.5 17 3.4 5.5 3 3l2.5.4 12 13M15 21l6-6m-3 3 3 3"/>'
};

function createSwitchButton(host, isRating) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'switch-btn' + (isRating ? ' rating-btn' : '') + (Sites.isA2Host(host) ? ' a2-switch-btn' : '');
    const icon = document.createElement('span');
    icon.className = 'btn-icon';
    const compare = Sites.COMPARISON_TARGETS.includes(host);
    let shape = SWITCH_ICONS.podium;
    if (!isRating) {
        shape = host === Sites.TS_HOSTS[0] ? SWITCH_ICONS.trophy : SWITCH_ICONS.mirror;
    } else if (compare) {
        shape = host === Sites.BATTLE ? SWITCH_ICONS.swords : SWITCH_ICONS.tiles;
    }
    icon.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`;
    const text = document.createElement('span');
    text.className = 'btn-text';
    text.textContent = compare || Sites.isA2Host(host) ? Sites.HOST_META[host].short : host;
    btn.appendChild(icon);
    btn.appendChild(text);
    const targetPath = Sites.convertPath(currentPath, currentHost, host);
    btn.title = Sites.buildUrl(host, targetPath);
    btn.addEventListener('click', function () {
        onSwitchClick(host);
    });
    return btn;
}

async function onSwitchClick(host) {
    await navigateToHost(host);
}

async function navigateToHost(host, pathOverride) {
    try {
        const path = pathOverride != null ? pathOverride : currentPath;
        const newPath = Sites.convertPath(path, currentHost, host);
        let newUrl = Sites.buildUrl(host, newPath);
        if (Sites.isTsHost(host) || Sites.isA2Host(host)) {
            const u = new URL(newUrl);
            u.searchParams.set('ts_switcher_direct', '1');
            newUrl = u.toString();
        }
        const tabs = await api.tabs.query({ active: true, currentWindow: true });
        const tabId = tabs[0].id;
        await api.tabs.update(tabId, { url: newUrl });
    } catch (error) {
        console.error('Switch error:', error);
    }
}

function renderCopyButtons() {
    const key = [
        currentHost,
        currentPath,
        visibilityKey(settings.visibleCopyHosts)
    ].join('|');

    if (key === lastCopyKey) {
        return;
    }
    lastCopyKey = key;

    const section = document.getElementById('copy-section');
    const tsRow = document.getElementById('copy-ts-row');
    const ratingRow = document.getElementById('copy-rating-row');
    const comparison = document.getElementById('copy-comparison');
    tsRow.innerHTML = '';
    ratingRow.innerHTML = '';
    comparison.innerHTML = '';

    if (!Sites.isSupportedHost(currentHost)) {
        section.classList.add('hidden');
        tsRow.classList.add('hidden');
        ratingRow.classList.add('hidden');
        return;
    }

    const tsCount = fillCopyRow(tsRow, Sites.TS_HOSTS, false);
    const ratingCount = fillCopyRow(ratingRow, Sites.RATING_HOSTS, true);
    const comparisonCount = fillCopyRow(comparison, Sites.COMPARISON_TARGETS, true);

    section.classList.toggle('hidden', tsCount + ratingCount + comparisonCount === 0);
}

function fillCopyRow(row, hosts, isRating) {
    let count = 0;
    hosts.forEach(function (host) {
        if (settings.visibleCopyHosts[host] === false) return;
        if (!Sites.hasExactPath(currentPath, currentHost, host)) return;

        const targetPath = Sites.convertPath(currentPath, currentHost, host);
        const url = Sites.buildUrl(host, targetPath);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'copy-btn copy-btn-secondary' + (isRating ? ' copy-btn-rating' : ' copy-btn-ts');
        btn.textContent = host === Sites.BATTLE && Sites.currentTarget(currentPath, currentHost) === Sites.BATTLE
            ? 'Битва' : Sites.HOST_META[host].short;
        btn.title = url;
        btn.addEventListener('click', function () {
            copyUrlForHost(host);
        });
        row.appendChild(btn);
        count++;
    });

    row.style.setProperty('--copy-cols', String(Math.max(count, 1)));
    row.classList.toggle('hidden', count === 0);
    return count;
}

async function copyUrlForHost(targetHost) {
    try {
        const newPath = Sites.convertPath(currentPath, currentHost, targetHost);
        const url = Sites.buildUrl(targetHost, newPath);
        await navigator.clipboard.writeText(url);

        const copyMessage = document.getElementById('copy-message');
        copyMessage.classList.remove('hidden');
        setTimeout(function () {
            copyMessage.classList.add('hidden');
        }, 2000);
    } catch (error) {
        console.error('Copy error:', error);
        alert('Не удалось скопировать ссылку');
    }
}
