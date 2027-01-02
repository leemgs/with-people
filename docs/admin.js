/* =========================================================================
 * Admin panel — manage year folders and photos directly from the browser
 * using the GitHub API. No backend required; runs on GitHub Pages.
 *
 * The repo owner supplies a fine-grained personal access token (Contents:
 * read & write, scoped to this repo). It is kept only in localStorage and
 * used to commit changes via the Git Data API, so each action is a single
 * atomic commit (image + regenerated input.txt together, large files ok).
 * ========================================================================= */
(function () {
    'use strict';

    const REPO = { owner: 'leemgs', name: 'with-people', branch: 'main' };
    const YEAR_BASE = 'docs/year';          // path within the repo
    const TEMPLATE_PATH = 'docs/year/template.html';
    const TOKEN_KEY = 'wp_gh_token';
    const MIN_YEAR = 2000;
    const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg', 'tif', 'tiff', 'heic', 'avif'];
    const UPLOAD_EXTS = ['jpg', 'jpeg', 'png'];
    const TIMESTAMP_NAME = /^(\d{8})-(\d{6})\.(jpg|jpeg|png)$/i;

    let token = '';
    try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }

    // ----- small DOM helpers -------------------------------------------------
    const $ = (id) => document.getElementById(id);
    const el = {};
    function cacheEls() {
        ['adminMenu', 'adminOverlay', 'adminClose', 'tokenInput', 'connectBtn',
         'disconnectBtn', 'connStatus', 'createSection', 'newYearSelect',
         'createYearBtn', 'createStatus', 'manageSection', 'manageYearSelect',
         'uploadInput', 'uploadBtn', 'uploadQueue', 'uploadStatus', 'uploadProgress', 'manageStatus', 'photoFilter',
         'photoList'].forEach(id => { el[id] = $(id); });
    }
    function setStatus(node, msg, kind) {
        node.textContent = msg || '';
        node.className = 'admin-status' + (kind ? ' ' + kind : '');
    }
    function isImage(name) {
        const ext = name.split('.').pop().toLowerCase();
        return IMAGE_EXTS.includes(ext);
    }

    // ----- base64 (UTF-8 safe for text; byte-exact for binary) ---------------
    function textToBase64(str) {
        return btoa(unescape(encodeURIComponent(str)));
    }
    function bytesToBase64(bytes) {
        let binary = '';
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
    }

    // ----- GitHub REST helper ------------------------------------------------
    async function gh(path, options) {
        options = options || {};
        let res;
        try {
            res = await fetch('https://api.github.com' + path, {
                method: options.method || 'GET',
                cache: 'no-store',
                headers: {
                    'Authorization': 'Bearer ' + token,
                    'Accept': 'application/vnd.github+json',
                    'X-GitHub-Api-Version': '2022-11-28'
                },
                body: options.body ? JSON.stringify(options.body) : undefined
            });
        } catch (e) {
            throw new Error('Could not reach the GitHub API. Check your network or browser privacy settings and try again.');
        }
        if (!res.ok) {
            let detail = '';
            try { detail = (await res.json()).message || ''; } catch (e) { /* ignore */ }
            const error = new Error(`GitHub API ${res.status}: ${detail || res.statusText}`);
            error.status = res.status;
            throw error;
        }
        return res.status === 204 ? null : res.json();
    }

    // GitHub treats the repository endpoint with a trailing slash as a
    // different (404) route. Keep the base URL slash-free when p is empty.
    const repoPath = (p) => `/repos/${REPO.owner}/${REPO.name}${p ? `/${p}` : ''}`;

    // List entries of a repo directory ([] if it does not exist).
    async function listDir(dirPath, ref = REPO.branch) {
        try {
            return await gh(repoPath(`contents/${dirPath}?ref=${encodeURIComponent(ref)}`));
        } catch (e) {
            if (e.status === 404) return [];
            throw e;
        }
    }

    /* Commit one or more file changes as a single commit via the Git Data API.
     * changes: [{ path, base64 } | { path, blobSha } | { path, remove: true }]
     */
    async function currentHead() {
        const ref = await gh(repoPath(`git/ref/heads/${REPO.branch}`));
        return ref.object.sha;
    }

    async function commitChanges(changes, message, baseSha, onProgress = () => {}) {
        baseSha = baseSha || await currentHead();
        const baseCommit = await gh(repoPath(`git/commits/${baseSha}`));

        const tree = [];
        for (const [index, c] of changes.entries()) {
            onProgress('blob', index);
            if (c.remove) {
                tree.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
            } else if (c.blobSha) {
                tree.push({ path: c.path, mode: '100644', type: 'blob', sha: c.blobSha });
            } else {
                const blob = await gh(repoPath('git/blobs'), {
                    method: 'POST', body: { content: c.base64, encoding: 'base64' }
                });
                tree.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
            }
        }

        onProgress('commit');
        const newTree = await gh(repoPath('git/trees'), {
            method: 'POST', body: { base_tree: baseCommit.tree.sha, tree }
        });
        const newCommit = await gh(repoPath('git/commits'), {
            method: 'POST', body: { message, tree: newTree.sha, parents: [baseSha] }
        });
        await gh(repoPath(`git/refs/heads/${REPO.branch}`), {
            method: 'PATCH', body: { sha: newCommit.sha, force: false }
        });
    }

    // Sorted image list for a year -> input.txt content (matches input_generate.py).
    function buildInputTxt(imageNames) {
        return imageNames.slice().sort().map(n => n).join('\n') + (imageNames.length ? '\n' : '');
    }

    async function imagesForYear(year, ref) {
        const entries = await listDir(`${YEAR_BASE}/${year}`, ref);
        return entries.filter(e => e.type === 'file' && isImage(e.name));
    }

    // ----- data: which year folders already exist ---------------------------
    let existingYears = [];
    async function loadExistingYears() {
        const entries = await listDir(YEAR_BASE);
        existingYears = entries
            .filter(e => e.type === 'dir' && /^\d{4}$/.test(e.name))
            .map(e => parseInt(e.name, 10))
            .sort((a, b) => b - a);
        return existingYears;
    }

    // ----- UI: connection ----------------------------------------------------
    function reflectConnection() {
        const connected = !!token;
        el.disconnectBtn.hidden = !connected;
        el.connectBtn.textContent = connected ? 'Update token' : 'Connect';
        el.createSection.hidden = !connected;
        el.manageSection.hidden = !connected;
        if (connected) el.tokenInput.value = '';
    }

    async function connect() {
        const val = el.tokenInput.value.trim();
        if (val) token = val;
        if (!token) { setStatus(el.connStatus, 'Please paste a token first.', 'err'); return; }
        el.connectBtn.disabled = true;
        setStatus(el.connStatus, 'Verifying token…');
        try {
            const repo = await gh(repoPath(''));
            if (!repo.permissions || !repo.permissions.push) {
                throw new Error('This token cannot write to the repo (needs Contents: write).');
            }
            try { localStorage.setItem(TOKEN_KEY, token); } catch (error) { /* ignore */ }
            setStatus(el.connStatus, `Connected as writer to ${repo.full_name}.`, 'ok');
            reflectConnection();
            await refreshYears();
        } catch (e) {
            token = '';
            try { localStorage.removeItem(TOKEN_KEY); } catch (error) { /* ignore */ }
            reflectConnection();
            setStatus(el.connStatus, e.message, 'err');
        } finally {
            el.connectBtn.disabled = false;
        }
    }

    function disconnect() {
        token = '';
        try { localStorage.removeItem(TOKEN_KEY); } catch (error) { /* ignore */ }
        setStatus(el.connStatus, 'Disconnected. Token removed from this browser.', 'ok');
        reflectConnection();
    }

    // ----- UI: year selectors ------------------------------------------------
    async function refreshYears() {
        await loadExistingYears();
        // New-year candidates: any year from MIN_YEAR..(thisYear+3) not yet present.
        const thisYear = new Date().getFullYear();
        const have = new Set(existingYears);
        const candidates = [];
        for (let y = thisYear + 3; y >= MIN_YEAR; y--) {
            if (!have.has(y)) candidates.push(y);
        }
        el.newYearSelect.innerHTML = candidates
            .map(y => `<option value="${y}">${y}</option>`).join('');

        el.manageYearSelect.innerHTML = existingYears
            .map(y => `<option value="${y}">${y}</option>`).join('');
        if (existingYears.length) await loadPhotos();
        else el.photoList.innerHTML = '';
    }

    // ----- create a new year -------------------------------------------------
    // Check the directory at the SAME commit used as the parent. Only retry
    // a rejected non-fast-forward write against a fresh snapshot; never force
    // push or rewrite an album already created by another editor.
    async function ensureYear(year) {
        const upper = new Date().getFullYear() + 3;
        if (!/^\d{4}$/.test(year) || Number(year) < MIN_YEAR || Number(year) > upper) {
            throw new Error('Select a valid album year.');
        }
        for (let attempt = 0; attempt < 4; attempt++) {
            const baseSha = await currentHead();
            const entries = await listDir(YEAR_BASE, baseSha);
            if (entries.some(entry => entry.name === year)) {
                const album = await listDir(`${YEAR_BASE}/${year}`, baseSha);
                if (album.some(e => e.type === 'file' && e.name === `${year}.html`) &&
                    album.some(e => e.type === 'file' && e.name === 'input.txt')) {
                    return false; // another session already completed creation
                }
                throw new Error(`The ${year} folder already exists but is incomplete. No files were overwritten.`);
            }
            const template = entries.find(entry => entry.type === 'file' &&
                entry.name === TEMPLATE_PATH.split('/').pop());
            if (!template || !template.sha) throw new Error('Could not load year template.');
            try {
                await commitChanges([
                    { path: `${YEAR_BASE}/${year}/${year}.html`, blobSha: template.sha },
                    { path: `${YEAR_BASE}/${year}/input.txt`, base64: textToBase64('') }
                ], `Create ${year} album folder`, baseSha);
                return true;
            } catch (e) {
                const conflict = e.status === 409 ||
                    (e.status === 422 && /fast.forward/i.test(e.message));
                if (!conflict || await currentHead() === baseSha) throw e;
                if (attempt === 3) {
                    throw new Error('Another GitHub update is in progress. Please try creating the year again shortly; no existing album was overwritten.');
                }
                setStatus(el.createStatus, 'Another GitHub update detected. Retrying safely…');
                await new Promise(resolve => setTimeout(resolve, 200 * (attempt + 1)));
            }
        }
    }

    async function createYear() {
        const year = el.newYearSelect.value;
        if (!year) return;
        el.createYearBtn.disabled = true;
        setStatus(el.createStatus, `Creating ${year}…`);
        try {
            const created = await ensureYear(year);
            setStatus(el.createStatus, created
                ? `Created ${year}. (GitHub Pages may take ~1 min to publish.)`
                : `${year} already exists. Opening the album manager.`, 'ok');
            try {
                await refreshYears();
                el.manageYearSelect.value = year;
                await loadPhotos();
            } catch (e) {
                setStatus(el.createStatus, `${year} exists, but refreshing the list failed. Reopen Admin to refresh.`, 'ok');
            }
        } catch (e) {
            setStatus(el.createStatus, e.message, 'err');
        } finally {
            el.createYearBtn.disabled = false;
        }
    }

    // ----- list photos of the selected year ----------------------------------
    async function loadPhotos() {
        const year = el.manageYearSelect.value;
        if (!year) { el.photoList.innerHTML = ''; return; }
        setStatus(el.manageStatus, 'Loading photos…');
        try {
            const imgs = await imagesForYear(year);
            renderPhotos(year, imgs);
            setStatus(el.manageStatus,
                `${imgs.length} photo${imgs.length === 1 ? '' : 's'} in ${year}.`, 'ok');
        } catch (e) {
            setStatus(el.manageStatus, e.message, 'err');
        }
    }

    let currentPhotos = [];
    let currentPhotosYear = '';

    function renderPhotos(year, imgs) {
        currentPhotos = imgs;
        currentPhotosYear = year;
        const query = (el.photoFilter && el.photoFilter.value || '').trim().toLowerCase();
        const visible = query ? imgs.filter(img => img.name.toLowerCase().includes(query)) : imgs;
        if (!imgs.length) {
            el.photoList.innerHTML = '<li class="photo-empty">No photos yet — upload some above.</li>';
            return;
        }
        if (!visible.length) {
            el.photoList.innerHTML = '<li class="photo-empty">No photos match this filter.</li>';
            return;
        }
        el.photoList.innerHTML = '';
        visible.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach(img => {
            const li = document.createElement('li');
            li.className = 'photo-item';

            const thumbnail = document.createElement('img');
            thumbnail.className = 'photo-thumb';
            thumbnail.src = `./year/${year}/${encodeURIComponent(img.name)}?v=${img.sha}`;
            thumbnail.alt = '';
            thumbnail.loading = 'lazy';

            const name = document.createElement('span');
            name.className = 'photo-name';
            name.textContent = img.name;

            const actions = document.createElement('span');
            actions.className = 'photo-actions';
            const replaceButton = actionButton('Replace', () => replacePhoto(year, img));
            const renameButton = actionButton('Rename', () => renamePhoto(year, img));
            const deleteButton = actionButton('Delete', () => deletePhoto(year, img), 'danger');
            actions.append(replaceButton, renameButton, deleteButton);
            li.append(thumbnail, name, actions);
            el.photoList.appendChild(li);
        });
    }

    function actionButton(label, onClick, kind) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `admin-btn small${kind ? ` ${kind}` : ''}`;
        button.textContent = label;
        button.disabled = uploadInProgress;
        button.addEventListener('click', () => { if (!uploadInProgress) onClick(); });
        return button;
    }

    // ----- upload ------------------------------------------------------------
    let pendingUploads = [];
    let uploadInProgress = false;

    function clearUploadQueue() {
        pendingUploads = [];
        el.uploadInput.value = '';
        el.uploadQueue.innerHTML = '';
        el.uploadBtn.disabled = true;
    }

    function pad2(value) {
        return String(value).padStart(2, '0');
    }

    function timestampName(date, extension) {
        return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-` +
            `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}.${extension}`;
    }

    function hasValidTimestamp(name) {
        const match = name.match(TIMESTAMP_NAME);
        if (!match) return false;
        const stamp = match[1] + match[2];
        const parts = [stamp.slice(0, 4), stamp.slice(4, 6), stamp.slice(6, 8),
            stamp.slice(8, 10), stamp.slice(10, 12), stamp.slice(12, 14)].map(Number);
        const date = new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]);
        return timestampName(date, match[3].toLowerCase()).toLowerCase() === name.toLowerCase();
    }

    function timestampedUploads(fileList) {
        const used = new Set();
        return Array.from(fileList)
            .filter(file => UPLOAD_EXTS.includes(file.name.split('.').pop().toLowerCase()))
            .map(file => {
                const extension = file.name.split('.').pop().toLowerCase();
                const modified = Number.isFinite(file.lastModified) && file.lastModified > 0
                    ? file.lastModified : Date.now();
                const date = new Date(modified);
                let name = timestampName(date, extension);
                while (used.has(name)) {
                    date.setSeconds(date.getSeconds() + 1);
                    name = timestampName(date, extension);
                }
                used.add(name);
                return { file, name };
            });
    }

    function stageUploadFiles(fileList) {
        if (uploadInProgress) return;
        pendingUploads = timestampedUploads(fileList);
        el.uploadQueue.innerHTML = '';

        pendingUploads.forEach((upload, index) => {
            const item = document.createElement('li');
            item.className = 'upload-queue-item';
            const label = document.createElement('label');
            label.textContent = `File ${index + 1}`;
            const input = document.createElement('input');
            input.type = 'text';
            input.value = upload.name;
            input.pattern = '\\d{8}-\\d{6}\\.(jpg|jpeg|png)';
            input.title = 'Use YYYYMMDD-HHMMSS.jpg, .jpeg, or .png';
            input.setAttribute('aria-label', `Filename for ${upload.file.name}`);
            input.addEventListener('input', () => { upload.name = input.value.trim(); });
            label.appendChild(input);
            item.appendChild(label);
            el.uploadQueue.appendChild(item);
        });

        el.uploadBtn.disabled = !pendingUploads.length;
        setStatus(el.manageStatus, pendingUploads.length
            ? `Filenames use each file's modified time. Review them, then click Upload selected.`
            : 'Choose one or more JPG, JPEG, or PNG files.', pendingUploads.length ? '' : 'err');
    }

    function validateUploadNames(uploads, existingNames, year) {
        const names = uploads.map(upload => upload.name);
        if (names.some(name => !name || name === '.' || name === '..' || /[\\/]/.test(name))) {
            throw new Error('Each image needs a valid filename without / or \\.');
        }
        if (names.some(name => !hasValidTimestamp(name))) {
            throw new Error('Use a valid date and time in YYYYMMDD-HHMMSS.jpg, .jpeg, or .png format.');
        }
        if (names.some(name => !name.startsWith(year))) {
            throw new Error(`Every filename in the ${year} album must start with ${year}.`);
        }
        const changedExtension = uploads.find(upload =>
            upload.name.split('.').pop().toLowerCase() !== upload.file.name.split('.').pop().toLowerCase());
        if (changedExtension) {
            throw new Error(`Keep the .${changedExtension.file.name.split('.').pop().toLowerCase()} extension for ${changedExtension.file.name}.`);
        }
        if (new Set(names).size !== names.length) {
            throw new Error('Selected images must use unique filenames.');
        }
        const conflict = names.find(name => existingNames.includes(name));
        if (conflict) {
            throw new Error(`"${conflict}" already exists. Choose another name or use Replace.`);
        }
        return names;
    }

    // Upload progress reflects completed files and actual GitHub phases,
    // not estimated byte percentages (fetch does not report upload bytes).
    function showUploadProgress(message, completed, total) {
        setStatus(el.uploadStatus, message, 'uploading');
        el.uploadProgress.hidden = false;
        el.uploadProgress.max = total;
        if (completed === null) el.uploadProgress.removeAttribute('value');
        else el.uploadProgress.value = completed;
    }

    function finishUpload(message, success) {
        setStatus(el.uploadStatus, message, success ? 'ok' : 'err');
        el.uploadProgress.hidden = true;
    }

    function lockUploadControls() {
        const controls = [el.uploadInput, el.manageYearSelect, el.newYearSelect,
            el.createYearBtn, el.connectBtn, el.disconnectBtn, el.tokenInput,
            el.adminClose, el.photoFilter,
            ...el.uploadQueue.querySelectorAll('input'),
            ...el.photoList.querySelectorAll('button')];
        const previous = controls.map(control => [control, control.disabled]);
        for (const control of controls) control.disabled = true;
        el.uploadBtn.disabled = true;
        el.uploadBtn.textContent = 'Uploading…';
        return () => {
            for (const [control, disabled] of previous) control.disabled = disabled;
            // The photo list can be rendered again while refreshing.
            for (const button of el.photoList.querySelectorAll('button')) button.disabled = false;
            el.uploadBtn.textContent = 'Upload selected';
            el.uploadBtn.disabled = !pendingUploads.length;
        };
    }

    async function uploadFiles() {
        if (uploadInProgress) return;
        const year = el.manageYearSelect.value;
        if (!year || !pendingUploads.length) {
            setStatus(el.manageStatus, 'Select a year and image files first.', 'err');
            return;
        }
        uploadInProgress = true;
        const unlock = lockUploadControls();
        const uploads = pendingUploads.slice();
        const total = uploads.length;
        try {
            showUploadProgress(`Preparing ${total} file(s)… Please keep this page open.`, null, total);
            const baseSha = await currentHead();
            const current = (await imagesForYear(year, baseSha)).map(image => image.name);
            const names = validateUploadNames(uploads, current, year);
            const changes = [];
            for (const [index, upload] of uploads.entries()) {
                showUploadProgress(`Preparing file ${index + 1} of ${total}…`, null, total);
                const buf = new Uint8Array(await upload.file.arrayBuffer());
                changes.push({ path: `${YEAR_BASE}/${year}/${upload.name}`, base64: bytesToBase64(buf) });
            }
            changes.push({ path: `${YEAR_BASE}/${year}/input.txt`,
                base64: textToBase64(buildInputTxt(current.concat(names))) });

            await commitChanges(changes, `Add ${total} photo(s) to ${year}`, baseSha, (phase, index) => {
                if (phase === 'blob' && index < total) {
                    showUploadProgress(`Uploading photo ${index + 1} of ${total} to GitHub… Please wait.`, index, total);
                } else if (phase === 'blob') {
                    showUploadProgress(`All ${total} photo(s) transferred. Updating album list…`, total, total);
                } else {
                    showUploadProgress('Saving changes to GitHub… Please wait.', null, total);
                }
            });
            clearUploadQueue();
            finishUpload(`✓ Uploaded ${total} photo(s) to ${year}. GitHub Pages may take a moment to update.`, true);
            await loadPhotos();
        } catch (e) {
            const message = e.status === 422 && /fast.forward/i.test(e.message)
                ? 'Another GitHub update occurred. Your files are still selected; click Upload selected to try again.'
                : e.message;
            finishUpload(`Upload failed: ${message}`, false);
        } finally {
            uploadInProgress = false;
            unlock();
        }
    }

    // ----- replace image contents while preserving its published URL --------
    function chooseReplacement(img) {
        return new Promise(resolve => {
            const picker = document.createElement('input');
            picker.type = 'file';
            picker.accept = `.${img.name.split('.').pop()},image/*`;
            picker.addEventListener('change', () => resolve(picker.files[0] || null), { once: true });
            picker.addEventListener('cancel', () => resolve(null), { once: true });
            picker.click();
        });
    }

    async function replacePhoto(year, img) {
        const file = await chooseReplacement(img);
        if (!file) return;

        const currentExt = img.name.split('.').pop().toLowerCase();
        const replacementExt = file.name.split('.').pop().toLowerCase();
        if (currentExt !== replacementExt) {
            setStatus(el.manageStatus,
                `Choose a .${currentExt} file to replace ${img.name}, or upload it as a new photo.`, 'err');
            return;
        }

        setStatus(el.manageStatus, `Replacing ${img.name}…`);
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            await commitChanges([
                { path: `${YEAR_BASE}/${year}/${img.name}`, base64: bytesToBase64(bytes) }
            ], `Replace ${img.name} in ${year}`);
            setStatus(el.manageStatus, `Replaced ${img.name}.`, 'ok');
            await loadPhotos();
        } catch (e) {
            setStatus(el.manageStatus, e.message, 'err');
        }
    }

    // ----- delete ------------------------------------------------------------
    async function deletePhoto(year, img) {
        if (!confirm(`Delete "${img.name}" from ${year}? This cannot be undone.`)) return;
        setStatus(el.manageStatus, `Deleting ${img.name}…`);
        try {
            const remaining = (await imagesForYear(year))
                .map(i => i.name).filter(n => n !== img.name);
            await commitChanges([
                { path: `${YEAR_BASE}/${year}/${img.name}`, remove: true },
                { path: `${YEAR_BASE}/${year}/input.txt`, base64: textToBase64(buildInputTxt(remaining)) }
            ], `Delete ${img.name} from ${year}`);
            setStatus(el.manageStatus, `Deleted ${img.name}.`, 'ok');
            await loadPhotos();
        } catch (e) {
            setStatus(el.manageStatus, e.message, 'err');
        }
    }

    // ----- rename (reuse the existing blob at a new path, then drop the old) --
    async function renamePhoto(year, img) {
        const ext = img.name.includes('.') ? img.name.split('.').pop() : '';
        const proposed = img.name;
        const input = prompt(`Rename "${img.name}" to:`, proposed);
        if (input === null) return;
        const newName = input.trim();
        if (!newName || newName === img.name) return;
        if (!isImage(newName)) {
            setStatus(el.manageStatus, `New name must keep an image extension (e.g. .${ext || 'jpg'}).`, 'err');
            return;
        }
        setStatus(el.manageStatus, `Renaming to ${newName}…`);
        try {
            const names = (await imagesForYear(year)).map(i => i.name);
            if (names.includes(newName)) throw new Error(`"${newName}" already exists.`);
            const updated = names.filter(n => n !== img.name).concat(newName);
            await commitChanges([
                { path: `${YEAR_BASE}/${year}/${newName}`, blobSha: img.sha },   // content-addressed: reuse blob
                { path: `${YEAR_BASE}/${year}/${img.name}`, remove: true },
                { path: `${YEAR_BASE}/${year}/input.txt`, base64: textToBase64(buildInputTxt(updated)) }
            ], `Rename ${img.name} -> ${newName} in ${year}`);
            setStatus(el.manageStatus, `Renamed to ${newName}.`, 'ok');
            await loadPhotos();
        } catch (e) {
            setStatus(el.manageStatus, e.message, 'err');
        }
    }

    // ----- open / close ------------------------------------------------------
    let adminOpener = null;
    function openAdmin() {
        adminOpener = document.activeElement;
        el.adminOverlay.hidden = false;
        el.adminMenu.setAttribute('aria-expanded', 'true');
        document.body.style.overflow = 'hidden';
        if (el.adminClose && typeof el.adminClose.focus === 'function') el.adminClose.focus();
        reflectConnection();
        if (token) { connect(); }   // auto-verify stored token & load years
    }
    function closeAdmin() {
        if (uploadInProgress) return;
        el.adminOverlay.hidden = true;
        el.adminMenu.setAttribute('aria-expanded', 'false');
        document.body.style.overflow = '';
        if (adminOpener && typeof adminOpener.focus === 'function') adminOpener.focus();
    }

    // ----- wire up -----------------------------------------------------------
    document.addEventListener('DOMContentLoaded', function () {
        cacheEls();
        el.adminMenu.addEventListener('click', openAdmin);
        el.adminClose.addEventListener('click', closeAdmin);
        el.adminOverlay.addEventListener('click', (e) => {
            if (e.target === el.adminOverlay) closeAdmin();
        });
        el.connectBtn.addEventListener('click', connect);
        el.disconnectBtn.addEventListener('click', disconnect);
        el.createYearBtn.addEventListener('click', createYear);
        el.manageYearSelect.addEventListener('change', () => {
            clearUploadQueue();
            loadPhotos();
        });
        el.uploadInput.addEventListener('change', (e) => stageUploadFiles(e.target.files));
        el.uploadBtn.addEventListener('click', uploadFiles);
        if (el.photoFilter) el.photoFilter.addEventListener('input', () => {
            if (currentPhotosYear) renderPhotos(currentPhotosYear, currentPhotos);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !el.adminOverlay.hidden) {
                e.preventDefault();
                closeAdmin();
            }
        });
    });
})();
