/* global self */
'use strict';

const Sites = (function () {
    const TS_HOSTS = [
        'rating.chgk.info',
        'rating.pecheny.me',
        'rating.pecheny.kz',
        'rating.pecheny.ru'
    ];

    const A2_HOSTS = ['a2.pecheny.me', 'a2.pecheny.kz', 'a2.pecheny.ru'];

    const RATING_HOSTS = [
        'rating.chgk.gg',
        'rating.chgk.fun',
        'chgk.quest',
        'elo-chgk.uk',
        ...A2_HOSTS
    ];

    const COMPARISON_HOST = 'chgk-ratings.vercel.app';
    // Both actions share a host, but have independent visibility settings.
    const BATTLE = COMPARISON_HOST + '/vs';
    const COMPARISON_TARGETS = [COMPARISON_HOST, BATTLE];
    const ALL_HOSTS = TS_HOSTS.concat(RATING_HOSTS, COMPARISON_HOST);
    const ALL_TARGETS = ALL_HOSTS.concat(BATTLE);

    const HOST_META = {
        'rating.chgk.info': { name: 'Основной сайт (rating.chgk.info)', short: 'info', color: '#4caf50', family: 'ts' },
        'rating.pecheny.me': { name: 'Зеркало (rating.pecheny.me)', short: '.me', color: '#ff9800', family: 'ts' },
        'rating.pecheny.kz': { name: 'Зеркало (rating.pecheny.kz)', short: '.kz', color: '#ff9800', family: 'ts' },
        'rating.pecheny.ru': { name: 'Зеркало (rating.pecheny.ru)', short: '.ru', color: '#ff9800', family: 'ts' },
        'rating.chgk.gg': { name: 'Рейтинг (rating.chgk.gg)', short: '.gg', color: '#2196f3', family: 'rating' },
        'rating.chgk.fun': { name: 'Рейтинг (rating.chgk.fun)', short: '.fun', color: '#2196f3', family: 'rating' },
        'chgk.quest': { name: 'Рейтинг (chgk.quest)', short: 'quest', color: '#2196f3', family: 'rating' },
        'elo-chgk.uk': { name: 'Рейтинг (elo-chgk.uk)', short: 'elo', color: '#2196f3', family: 'rating' },
        'a2.pecheny.kz': { name: 'Рейтинг (a2.pecheny.kz)', short: 'a2.kz', color: '#2196f3', family: 'rating' },
        'a2.pecheny.ru': { name: 'Рейтинг (a2.pecheny.ru)', short: 'a2.ru', color: '#2196f3', family: 'rating' },
        'a2.pecheny.me': { name: 'Рейтинг (a2.pecheny.me)', short: 'a2.me', color: '#2196f3', family: 'rating' },
        [COMPARISON_HOST]: { name: 'Все рейтинги', short: 'Все рейтинги', color: '#2196f3' },
        [BATTLE]: { name: 'Сравнить с…', short: 'Сравнить с…', color: '#2196f3' }
    };

    const PAGE_TYPES = { PLAYER: 'player', TOURNAMENT: 'tournament', TEAM: 'team' };

    function splitPath(path) {
        const q = path.indexOf('?');
        const h = path.indexOf('#');
        let end = path.length;
        if (q >= 0) end = Math.min(end, q);
        if (h >= 0) end = Math.min(end, h);
        const pathname = path.slice(0, end);
        const suffix = path.slice(end);
        return { pathname, suffix };
    }

    function isTsHost(host) {
        return TS_HOSTS.indexOf(host) >= 0;
    }

    function isA2Host(host) {
        return A2_HOSTS.indexOf(host) >= 0;
    }

    function isRatingHost(host) {
        return host === COMPARISON_HOST || RATING_HOSTS.includes(host);
    }

    function isSupportedHost(host) {
        return ALL_HOSTS.indexOf(host) >= 0;
    }

    function isHomePage(path, host) {
        const { pathname, suffix } = splitPath(path);
        if (host === COMPARISON_HOST) return pathname === '/' && !suffix.startsWith('?');
        if (host === 'rating.chgk.gg') {
            return pathname === '/' || pathname === '/b/' || pathname === '/b';
        }
        return pathname === '/' || pathname === '';
    }

    function getDefaultHome(host) {
        return host === 'rating.chgk.gg' ? '/b/' : '/';
    }

    function currentTarget(path, host) {
        return host === COMPARISON_HOST && /^\/vs\/?$/.test(splitPath(path).pathname) ? BATTLE : host;
    }

    function comparisonInfo(path) {
        const { pathname, suffix } = splitPath(path);
        if (!/^\/(?:vs\/?)?$/.test(pathname)) return null;
        const params = new URLSearchParams(suffix.split('#')[0]);
        const entries = [...params].filter(([key]) => key === 'player' || key === 'team');
        if (entries.length !== 1) return null;
        const [type, id] = entries[0];
        if (/^\d{1,7}$/.test(id)) return { type, id, tail: '' };
        // A completed battle can be shared, but has no single matching entity.
        if (pathname !== '/' && /^\d{1,7},\d{1,7}$/.test(id)) return { pair: true };
        return null;
    }

    /** @returns {{ type: string, id: string, tail: string } | null} */
    function getPageInfo(path, host) {
        if (host === COMPARISON_HOST) {
            const info = comparisonInfo(path);
            return info && !info.pair ? info : null;
        }
        const { pathname } = splitPath(path);

        if (isTsHost(host)) {
            const m = pathname.match(/^\/(player|players|tournament|tournaments|teams)\/(\d+)(\/.*)?$/);
            if (!m) return null;
            const type = m[1] === 'teams' ? PAGE_TYPES.TEAM
                : m[1] === 'players' ? PAGE_TYPES.PLAYER
                    : m[1] === 'tournaments' ? PAGE_TYPES.TOURNAMENT
                        : m[1];
            return { type, id: m[2], tail: m[3] || '' };
        }

        if (host === 'rating.chgk.gg') {
            const m = pathname.match(/^\/b\/(player|tournament|team)\/(\d+)(\/.*)?$/);
            if (!m) return null;
            return { type: m[1], id: m[2], tail: m[3] || '' };
        }

        if (host === 'rating.chgk.fun') {
            const m = pathname.match(/^\/(player|players|tournament|teams)\/(\d+)(\/.*)?$/);
            if (!m) return null;
            const type = m[1] === 'teams' ? PAGE_TYPES.TEAM
                : m[1] === 'players' ? PAGE_TYPES.PLAYER
                    : m[1];
            return { type, id: m[2], tail: m[3] || '' };
        }

        if (host === 'chgk.quest') {
            const m = pathname.match(/^\/(player|team|tournament)\/(\d+)(\/.*)?$/);
            if (!m) return null;
            return { type: m[1], id: m[2], tail: m[3] || '' };
        }

        if (host === 'elo-chgk.uk' || isA2Host(host)) {
            const m = pathname.match(/^\/(players|teams|tournaments)\/(\d+)(\/.*)?$/);
            if (!m) return null;
            const type = m[1] === 'teams' ? PAGE_TYPES.TEAM
                : m[1] === 'players' ? PAGE_TYPES.PLAYER
                    : PAGE_TYPES.TOURNAMENT;
            return { type, id: m[2], tail: m[3] || '' };
        }

        return null;
    }

    function canShowRatingSwitch(path, host) {
        return isHomePage(path, host) || getPageInfo(path, host) !== null;
    }

    /** Exact mapping for switch/copy: home, player/tournament/team, or TS↔TS / A2↔A2 (shared path). */
    function hasExactPath(path, fromHost, toHost) {
        if (COMPARISON_TARGETS.includes(toHost)) {
            if (isHomePage(path, fromHost)) return toHost === COMPARISON_HOST;
            const info = fromHost === COMPARISON_HOST ? comparisonInfo(path) : getPageInfo(path, fromHost);
            if (!info) return false;
            if (info.pair) return toHost === BATTLE;
            return info.type !== PAGE_TYPES.TOURNAMENT && /^\d{1,7}$/.test(info.id);
        }
        if (fromHost === toHost) return true;
        if (isHomePage(path, fromHost)) return true;
        if (getPageInfo(path, fromHost) !== null) return true;
        return (isTsHost(fromHost) && isTsHost(toHost)) || (isA2Host(fromHost) && isA2Host(toHost));
    }

    function buildPathForPage(info, host) {
        const { type, id } = info;

        if (COMPARISON_TARGETS.includes(host)) {
            return `${host === BATTLE ? '/vs' : '/'}?${type}=${id}`;
        }

        if (isTsHost(host)) {
            const seg = type === PAGE_TYPES.TEAM ? 'teams'
                : type === PAGE_TYPES.PLAYER ? 'players'
                    : 'tournament';
            return `/${seg}/${id}`;
        }

        if (host === 'rating.chgk.gg') {
            return `/b/${type}/${id}/`;
        }

        if (host === 'rating.chgk.fun') {
            const seg = type === PAGE_TYPES.TEAM ? 'teams'
                : type === PAGE_TYPES.PLAYER ? 'player'
                    : 'tournament';
            return `/${seg}/${id}`;
        }

        if (host === 'chgk.quest') {
            const seg = type === PAGE_TYPES.TEAM ? 'team' : type;
            return `/${seg}/${id}`;
        }

        if (host === 'elo-chgk.uk' || isA2Host(host)) {
            const seg = type === PAGE_TYPES.TEAM ? 'teams'
                : type === PAGE_TYPES.PLAYER ? 'players'
                    : 'tournaments';
            return `/${seg}/${id}` + (isA2Host(host) ? '/' : '');
        }

        return getDefaultHome(host);
    }

    /** Drop elo UI query (sort/dir); keep other params and hash. */
    function suffixForTarget(suffix, fromHost) {
        if (fromHost === COMPARISON_HOST) return '';
        if (fromHost !== 'elo-chgk.uk' || !suffix) return suffix;

        const hashIdx = suffix.indexOf('#');
        const queryPart = hashIdx >= 0 ? suffix.slice(0, hashIdx) : suffix;
        const hashPart = hashIdx >= 0 ? suffix.slice(hashIdx) : '';
        if (!queryPart.startsWith('?')) return suffix;

        const params = new URLSearchParams(queryPart.slice(1));
        params.delete('sort');
        params.delete('dir');
        const q = params.toString();
        return (q ? '?' + q : '') + hashPart;
    }

    function convertPath(path, fromHost, toHost) {
        // Mirrors within TS or A2 share the entire route, including subpages.
        if (currentTarget(path, fromHost) === toHost || (isTsHost(fromHost) && isTsHost(toHost))
            || (isA2Host(fromHost) && isA2Host(toHost))) return path;

        const { suffix } = splitPath(path);
        const fullSuffix = suffixForTarget(suffix, fromHost);
        const toRating = isRatingHost(toHost) || toHost === BATTLE;

        if (isHomePage(path, fromHost)) {
            return getDefaultHome(toHost) + (toRating ? '' : fullSuffix);
        }

        const info = getPageInfo(path, fromHost);
        if (!info) {
            // Unknown cross-family/rating routes have no exact mapping;
            // callers hide those buttons instead of navigating to this fallback.
            return getDefaultHome(toHost) + (toRating ? '' : fullSuffix);
        }

        if (toRating) {
            return buildPathForPage(info, toHost);
        }

        const tail = info.tail || '';
        return buildPathForPage(info, toHost) + tail + fullSuffix;
    }

    function buildUrl(host, path) {
        return `https://${host === BATTLE ? COMPARISON_HOST : host}${path}`;
    }

    return {
        TS_HOSTS,
        A2_HOSTS,
        RATING_HOSTS,
        ALL_HOSTS,
        ALL_TARGETS,
        COMPARISON_HOST,
        COMPARISON_TARGETS,
        BATTLE,
        currentTarget,
        HOST_META,
        PAGE_TYPES,
        isTsHost,
        isA2Host,
        isRatingHost,
        isSupportedHost,
        isHomePage,
        getDefaultHome,
        getPageInfo,
        canShowRatingSwitch,
        hasExactPath,
        buildPathForPage,
        convertPath,
        buildUrl
    };
}());

if (typeof self !== 'undefined') {
    self.Sites = Sites;
}
if (typeof window !== 'undefined') {
    window.Sites = Sites;
}
