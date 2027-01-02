const startYear = 2000;
const currentYear = new Date().getFullYear();
const yearsPerPage = 10;
let currentPage = 1;
// Albums can be created ahead of time (e.g. 2027 before it arrives), so the
// grid starts from the highest existing future year rather than the calendar
// year. Resolved on load by probing upward from currentYear.
let topYear = currentYear;

const LANGUAGE_KEY = 'wp_language';
const translations = {
    en: {
        heroTitle: 'Photo Gallery', heroAccent: 'with My Loved Ones',
        subtitle: 'A curated collection of cherished memories',
        message: "Despite our rigorous selection criteria, congratulations on earning a proud spot in the album of my life's cherished memories. You've made it, and I couldn't be happier to have you as part of these unforgettable moments!",
        browseByYear: 'Browse by Year', albumTimeline: 'Album availability · this page', albumCoverage: 'Albums available / years shown', albumEntries: 'Listed photo entries · available albums', albumSource: 'Source: each year’s album list (input.txt). Only listed photos are counted; photos are not loaded for this summary. Bars compare available entries with the largest year on the current page, not the entire archive. Select a linked year to open its album.', albumUnknown: 'Not listed or unavailable', previous: 'Previous', next: 'Next',
        browseStatus: 'Browse the albums by year', viewAlbum: 'View album',
        comingSoon: 'Coming soon',
        loadingAlbums: 'Loading albums…',
        albumsAvailable: (total, count) =>
            `${total} items, ${count} album${count === 1 ? '' : 's'} available`,
        photosCount: (n) => `${n} photo${n === 1 ? '' : 's'}`,
        languageLabel: 'Language', themeTitle: 'Toggle day / night',
        adminTitle: 'Manage years & photos', day: '☀️ Day', night: '🌙 Night'
    },
    ko: {
        heroTitle: '사진 갤러리', heroAccent: '소중한 사람들과 함께',
        subtitle: '소중한 추억을 정성껏 모은 공간입니다',
        message: '엄선된 소중한 추억의 앨범에 함께해 주신 여러분을 진심으로 환영합니다. 잊지 못할 순간의 한 페이지를 함께 채울 수 있어 정말 행복합니다!',
        browseByYear: '연도별 앨범', albumTimeline: '연도별 앨범 현황 · 현재 페이지', albumCoverage: '앨범 있는 연도 / 표시 연도', albumEntries: '표시된 앨범의 등록 사진 항목 수', albumSource: '근거: 각 연도의 앨범 목록(input.txt). 목록 항목 수만 집계하며 사진은 이 요약에 불러오지 않습니다. 막대는 현재 페이지의 최대 항목 수를 기준으로 비교하며, 연도 링크로 앨범을 열 수 있습니다.', albumUnknown: '목록 없음 또는 조회 불가', previous: '이전', next: '다음',
        browseStatus: '연도별 앨범을 둘러보세요', viewAlbum: '앨범 보기',
        comingSoon: '준비 중',
        loadingAlbums: '앨범을 불러오는 중…',
        albumsAvailable: (total, count) =>
            `전체 ${total}개 중 ${count}개 앨범을 볼 수 있습니다`,
        photosCount: (n) => `사진 ${n}장`,
        languageLabel: '언어 선택', themeTitle: '낮/밤 테마 전환',
        adminTitle: '연도와 사진 관리', day: '☀️ 낮', night: '🌙 밤'
    }
};

function readLanguage() {
    try {
        return localStorage.getItem(LANGUAGE_KEY) === 'ko' ? 'ko' : 'en';
    } catch (error) {
        return 'en';
    }
}
let currentLanguage = readLanguage();

function t(key) { return translations[currentLanguage][key]; }

function applyLanguage(language, reloadYears = true) {
    currentLanguage = language === 'ko' ? 'ko' : 'en';
    try { localStorage.setItem(LANGUAGE_KEY, currentLanguage); } catch (error) { /* ignore */ }
    document.documentElement.lang = currentLanguage;
    document.title = currentLanguage === 'ko' ? '소중한 사람들과 함께하는 사진 갤러리' : 'Photo Gallery with My Loved Ones';
    document.querySelectorAll('[data-i18n]').forEach(node => {
        node.textContent = t(node.dataset.i18n);
    });
    document.querySelectorAll('.language-option').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.lang === currentLanguage));
    });
    const languageSwitch = document.querySelector('.language-switch');
    if (languageSwitch) languageSwitch.setAttribute('aria-label', t('languageLabel'));
    const themeToggle = document.getElementById('themeToggle');
    const adminMenu = document.getElementById('adminMenu');
    if (themeToggle) {
        themeToggle.title = t('themeTitle');
        themeToggle.textContent = document.body.classList.contains('night') ? t('day') : t('night');
    }
    if (adminMenu) adminMenu.title = t('adminTitle');
    if (reloadYears && document.getElementById('yearList').children.length) loadYears(currentPage);
}

document.querySelectorAll('.language-option').forEach(button => {
    button.addEventListener('click', () => applyLanguage(button.dataset.lang));
});
applyLanguage(currentLanguage, false);

/* ---------- year folder probing (cached, with photo counts) ---------- */
const yearCache = new Map();

function fetchYearInfo(year) {
    if (yearCache.has(year)) return Promise.resolve(yearCache.get(year));
    const url = `./year/${year}/input.txt`;
    const info = fetch(url, { cache: 'no-store' })
        .then(response => {
            if (response.status === 404) return { exists: false, count: 0 };
            if (!response.ok) throw new Error('Album request failed');
            return response.text().then(text => {
                const count = text.split('\n').map(line => line.trim()).filter(Boolean).length;
                return { exists: true, count };
            });
        })
        .then(result => {
            yearCache.set(year, result);
            return result;
        })
        .catch(() => {
            yearCache.delete(year);
            return { exists: false, count: 0 };
        });
    yearCache.set(year, info);
    return info;
}

function checkFolderExists(year) {
    return fetchYearInfo(year).then(info => info.exists);
}

// Probe currentYear+1, +2, … to include albums created for future years.
async function resolveTopYear() {
    let y = currentYear;
    for (let ahead = currentYear + 1; ahead <= currentYear + 10; ahead++) {
        if (await checkFolderExists(ahead)) y = ahead;
        else break;
    }
    topYear = y;
}

function buildYearCard(year, info) {
    const li = document.createElement('li');
    li.className = 'year-item';
    if (info.exists) {
        const a = document.createElement('a');
        a.className = 'year-card available';
        a.href = `./year/${year}/${year}.html`;
        a.setAttribute('aria-label', `${year} — ${t('viewAlbum')} (${t('photosCount')(info.count)})`);
        const number = document.createElement('span');
        number.className = 'year-number';
        number.textContent = String(year);
        const label = document.createElement('span');
        label.className = 'year-label';
        label.textContent = t('viewAlbum');
        const count = document.createElement('span');
        count.className = 'year-count';
        count.textContent = t('photosCount')(info.count);
        a.append(number, label, count);
        li.appendChild(a);
    } else {
        const card = document.createElement('span');
        card.className = 'year-card unavailable';
        card.setAttribute('aria-disabled', 'true');
        const number = document.createElement('span');
        number.className = 'year-number';
        number.textContent = String(year);
        const label = document.createElement('span');
        label.className = 'year-label';
        label.textContent = t('comingSoon');
        card.append(number, label);
        li.appendChild(card);
    }
    return li;
}

// Summarize only records already fetched by the gallery; do not scan or
// retrieve additional photos or add private metadata.
function renderAlbumTimeline(years) {
    const box = document.getElementById('albumTimeline');
    const list = document.createElement('ul');
    const heading = document.createElement('h3');
    heading.textContent = t('albumTimeline');
    const maximum = Math.max(1, ...years.map(y => y.info.exists ? y.info.count : 0));
    for (const {year, info} of years) {
        const row = document.createElement('li');
        const label = document.createElement(info.exists ? 'a' : 'span');
        label.textContent = String(year);
        if (info.exists) {
            label.href = `./year/${year}/${year}.html`;
            label.setAttribute('aria-label', `${year} — ${t('viewAlbum')} (${t('photosCount')(info.count)})`);
        }
        const track = document.createElement('span');
        track.className = 'album-track';
        track.setAttribute('aria-hidden','true');
        const fill = document.createElement('span');
        fill.setAttribute('style', '--album-share:' + (info.exists ? info.count / maximum * 100 : 0) + '%');
        track.appendChild(fill);
        const value = document.createElement('span');
        value.textContent = info.exists ? t('photosCount')(info.count) : t('albumUnknown');
        row.append(label, track, value);
        list.appendChild(row);
    }
    const source = document.createElement('p');
    source.textContent = t('albumSource');
    const summary = document.createElement('div');
    summary.className = 'album-coverage';
    const total = years.filter(y => y.info.exists).length;
    const knownPhotos = years.filter(y => y.info.exists).reduce((sum, y) => sum + y.info.count, 0);
    for (const [label, value] of [[t('albumCoverage'), `${total} / ${years.length}`],
                                  [t('albumEntries'), String(knownPhotos)]]) {
        const card = document.createElement('div');
        const count = document.createElement('strong');
        count.textContent = value;
        const description = document.createElement('span');
        description.textContent = label;
        card.append(count, description);
        summary.appendChild(card);
    }
    box.replaceChildren(heading, summary, list, source);
}

let loadGeneration = 0;

function loadYears(page) {
    const generation = ++loadGeneration;
    const yearList = document.getElementById('yearList');
    const statusText = document.getElementById('statusText');
    if (statusText) statusText.textContent = t('loadingAlbums');
    yearList.setAttribute('aria-busy', 'true');

    const start = (page - 1) * yearsPerPage;
    const end = start + yearsPerPage;

    const yearsToCheck = [];
    for (let year = topYear - start; year > topYear - end && year >= startYear; year--) {
        yearsToCheck.push(year);
    }

    Promise.all(yearsToCheck.map(year => fetchYearInfo(year).then(info => ({ year, info }))))
        .then(years => {
            if (generation !== loadGeneration) return;
            yearList.replaceChildren(...years.map(({ year, info }) => buildYearCard(year, info)));
            yearList.removeAttribute('aria-busy');
            renderAlbumTimeline(years);

            const availableCount = years.filter(y => y.info.exists).length;
            if (statusText) {
                statusText.textContent = t('albumsAvailable')(years.length, availableCount);
            }

            document.getElementById('prevBtn').disabled = page === 1;
            document.getElementById('nextBtn').disabled = end >= (topYear - startYear + 1);
        });
}

document.getElementById('prevBtn').addEventListener('click', () => {
    if (currentPage > 1) {
        currentPage--;
        loadYears(currentPage);
    }
});

document.getElementById('nextBtn').addEventListener('click', () => {
    if (currentPage * yearsPerPage < (topYear - startYear + 1)) {
        currentPage++;
        loadYears(currentPage);
    }
});

// 초기 로드
resolveTopYear().then(() => loadYears(currentPage));
