'use strict';

/**
 * search.js — School search with autocomplete, partial matching, zoom-to-result
 * Searches NAME, DISTRICT, CITY fields.
 * "Nothing Disappears" rule: can find any school regardless of current zoom/filter.
 * School Infrastructure GIS Dashboard
 */

const SearchModule = (() => {

    let _searchIndex = [];     // { name, district, city, feature }
    let _activeResults = [];   // current suggestion list
    let _selectedIndex = -1;
    let _inputEl = null;
    let _suggestionsEl = null;
    let _resultsListEl = null;

    const debouncedSearch = null; // set in init

    // ─────────────────────────────────────────────────────────────────────────
    // BUILD SEARCH INDEX
    // ─────────────────────────────────────────────────────────────────────────
    function buildIndex(features) {
        _searchIndex = features.map(f => {
            const p = f.properties || {};
            return {
                name:     (p.NAME     || '').trim(),
                district: (p.DISTRICT || '').trim(),
                city:     (p.CITY     || '').trim(),
                level:    (p.LEVEL    || '').trim(),
                type:     (p.TYPE     || '').trim(),
                grade:    (p.GRADE    || '').trim(),
                searchText: [
                    p.NAME, p.DISTRICT, p.CITY, p.LEVEL, p.GRADE
                ].filter(Boolean).join(' ').toLowerCase(),
                feature: f
            };
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SEARCH LOGIC
    // ─────────────────────────────────────────────────────────────────────────

    /**
     * Perform a search against the index.
     * Returns scored, sorted results.
     */
    function search(query) {
        if (!query || query.trim().length < 1) return [];
        const q = query.trim().toLowerCase();
        const terms = q.split(/\s+/);

        const results = [];

        _searchIndex.forEach(item => {
            let score = 0;

            // Exact name match (highest score)
            if (item.name.toLowerCase() === q) score += 100;
            // Name starts with query
            else if (item.name.toLowerCase().startsWith(q)) score += 80;
            // Name contains query
            else if (item.name.toLowerCase().includes(q)) score += 60;

            // District match
            if (item.district.toLowerCase().includes(q)) score += 30;
            if (item.city.toLowerCase().includes(q)) score += 20;

            // All terms present somewhere
            const allTermsMatch = terms.every(t => item.searchText.includes(t));
            if (allTermsMatch && score === 0) score += 10;

            if (score > 0) results.push({ ...item, score });
        });

        return results.sort((a, b) => b.score - a.score).slice(0, 50);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // AUTOCOMPLETE SUGGESTIONS
    // ─────────────────────────────────────────────────────────────────────────
    function _showSuggestions(query) {
        if (!_suggestionsEl) return;
        const results = search(query);
        _activeResults = results;
        _selectedIndex = -1;

        if (!query.trim() || results.length === 0) {
            _hideSuggestions();
            return;
        }

        const html = results.slice(0, 8).map((r, i) => {
            const color = Utils.getLevelColor(r.level);
            const nameHtml = _highlightMatch(Utils.sanitize(r.name), query);
            const distHtml = r.district ? `<span class="suggestion-dist">${Utils.sanitize(r.district)}</span>` : '';
            return `<div class="suggestion-item" data-index="${i}" tabindex="-1">
                <span class="suggestion-dot" style="background:${color}"></span>
                <div class="suggestion-text">
                    <span class="suggestion-name">${nameHtml}</span>
                    <span class="suggestion-meta">${Utils.sanitize(r.level)}${distHtml ? ' · ' + distHtml : ''}</span>
                </div>
            </div>`;
        }).join('');

        _suggestionsEl.innerHTML = html;
        _suggestionsEl.classList.add('active');

        // Click handlers
        _suggestionsEl.querySelectorAll('.suggestion-item').forEach(el => {
            el.addEventListener('click', () => {
                const idx = parseInt(el.dataset.index);
                if (_activeResults[idx]) _selectResult(_activeResults[idx]);
            });
        });
    }

    function _hideSuggestions() {
        if (_suggestionsEl) _suggestionsEl.classList.remove('active');
        _selectedIndex = -1;
    }

    function _highlightMatch(text, query) {
        const q = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (!q) return text;
        return text.replace(new RegExp(`(${q})`, 'gi'), '<mark>$1</mark>');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // KEYBOARD NAVIGATION
    // ─────────────────────────────────────────────────────────────────────────
    function _handleKeydown(e) {
        const items = _suggestionsEl?.querySelectorAll('.suggestion-item') || [];
        const count = items.length;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            _selectedIndex = (_selectedIndex + 1) % count;
            _highlightSuggestion(items, _selectedIndex);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            _selectedIndex = (_selectedIndex - 1 + count) % count;
            _highlightSuggestion(items, _selectedIndex);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (_selectedIndex >= 0 && _activeResults[_selectedIndex]) {
                _selectResult(_activeResults[_selectedIndex]);
            } else if (_activeResults.length > 0) {
                _selectResult(_activeResults[0]);
            }
        } else if (e.key === 'Escape') {
            _hideSuggestions();
            _inputEl?.blur();
        }
    }

    function _highlightSuggestion(items, idx) {
        items.forEach((el, i) => el.classList.toggle('active', i === idx));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SELECT A RESULT
    // ─────────────────────────────────────────────────────────────────────────
    function _selectResult(result) {
        if (!result?.feature) return;

        // Update input value
        if (_inputEl) _inputEl.value = result.name;
        _hideSuggestions();

        // Zoom directly to the school
        SchoolsModule.zoomToSchool(result.feature);

        // After zoom, mark this as the searched marker (always shows label)
        setTimeout(() => {
            const entry = SchoolsModule.getAllFeatures().length > 0
                ? SchoolsModule.findByObjectId(result.feature.properties.OBJECTID)
                : null;
            if (entry) SchoolsModule.setSearchedMarker(entry.marker);
        }, 1300);

        // Emit event for results panel
        EventBus.emit('search:result', { feature: result.feature });

        // Update results panel with single result
        _showResultsPanel([result.feature]);
    }

    /** Run a full search and display results in the results panel */
    function runSearch(query) {
        if (!query || !query.trim()) {
            clearSearch();
            return;
        }
        const results = search(query);
        _showSuggestions(query);
        _showResultsPanel(results.map(r => r.feature));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // RESULTS PANEL
    // ─────────────────────────────────────────────────────────────────────────
    function _showResultsPanel(features) {
        if (!_resultsListEl) return;

        const count = features.length;
        const countEl = document.getElementById('result-count');
        if (countEl) countEl.textContent = `${count} result${count !== 1 ? 's' : ''}`;

        if (count === 0) {
            _resultsListEl.innerHTML = `<div class="no-results">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
                <p>No schools found</p>
            </div>`;
            return;
        }

        const html = features.slice(0, 50).map(f => {
            const p = f.properties || {};
            const name = p.NAME || 'Unknown';
            const level = p.LEVEL || '—';
            const district = p.DISTRICT?.trim() || 'No district';
            const type = p.TYPE || '—';
            const color = Utils.getLevelColor(level);

            return `<div class="result-item" data-objectid="${p.OBJECTID}">
                <div class="result-symbol" style="background:${color}"></div>
                <div class="result-info">
                    <div class="result-name">${Utils.sanitize(name)}</div>
                    <div class="result-meta">${Utils.sanitize(level)} · ${Utils.sanitize(type)}</div>
                    <div class="result-district">${Utils.sanitize(district)}</div>
                </div>
                <button class="result-zoom-btn" title="Zoom to school" aria-label="Zoom to ${Utils.sanitize(name)}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/><path d="M11 8v6m-3-3h6"/></svg>
                </button>
            </div>`;
        }).join('');

        _resultsListEl.innerHTML = html;

        // Bind click events
        _resultsListEl.querySelectorAll('.result-item').forEach(el => {
            const oid = parseInt(el.dataset.objectid);
            el.addEventListener('click', (e) => {
                if (e.target.closest('.result-zoom-btn') || e.target === e.currentTarget || e.target.closest('.result-info')) {
                    const feature = SchoolsModule.getAllFeatures().find(f => f.properties.OBJECTID === oid);
                    if (feature) {
                        SchoolsModule.zoomToSchool(feature);
                        // Highlight this item
                        _resultsListEl.querySelectorAll('.result-item').forEach(r => r.classList.remove('active'));
                        el.classList.add('active');
                    }
                }
            });
        });

        // Ensure results panel is visible
        const panel = document.getElementById('results-panel');
        if (panel) panel.classList.remove('collapsed');
    }

    /** Show results specifically for filters (adds Zoom to Results button) */
    function _showFilteredResults(features) {
        if (!_resultsListEl) return;
        
        const count = features.length;
        const countEl = document.getElementById('result-count');
        if (countEl) countEl.textContent = `${count} result${count !== 1 ? 's' : ''}`;

        if (count === 0) {
            _resultsListEl.innerHTML = `<div class="no-results">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
                <p>No schools match filters</p>
            </div>`;
            return;
        }

        // Add a "Zoom to Results" button at the top if there are results
        let html = `
            <div style="padding: 0 16px 12px; border-bottom: 1px solid var(--border); margin-bottom: 8px;">
                <button id="zoom-results-btn" class="btn btn-primary" style="width: 100%; display: flex; align-items: center; justify-content: center; gap: 6px;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                    Zoom to Results
                </button>
            </div>
        `;

        html += features.slice(0, 50).map(f => {
            const p = f.properties || {};
            const name = p.NAME || 'Unknown';
            const level = p.LEVEL || '—';
            const district = p.DISTRICT?.trim() || 'No district';
            const type = p.TYPE || '—';
            const color = Utils.getLevelColor(level);

            return `<div class="result-item" data-objectid="${p.OBJECTID}">
                <div class="result-symbol" style="background:${color}"></div>
                <div class="result-info">
                    <div class="result-name">${Utils.sanitize(name)}</div>
                    <div class="result-meta">${Utils.sanitize(level)} · ${Utils.sanitize(type)}</div>
                    <div class="result-district">${Utils.sanitize(district)}</div>
                </div>
                <button class="result-zoom-btn" title="Zoom to school" aria-label="Zoom to ${Utils.sanitize(name)}">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/><path d="M11 8v6m-3-3h6"/></svg>
                </button>
            </div>`;
        }).join('');

        _resultsListEl.innerHTML = html;

        // Bind "Zoom to Results" button
        const zoomBtn = document.getElementById('zoom-results-btn');
        if (zoomBtn) {
            zoomBtn.addEventListener('click', () => {
                const bounds = SchoolsModule.getBoundsOfFeatures(features);
                if (bounds) {
                    MapModule.getMap().fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
                }
            });
        }

        // Bind click events for individual results
        _resultsListEl.querySelectorAll('.result-item').forEach(el => {
            const oid = parseInt(el.dataset.objectid);
            el.addEventListener('click', (e) => {
                if (e.target.closest('.result-zoom-btn') || e.target === e.currentTarget || e.target.closest('.result-info')) {
                    const feature = SchoolsModule.getAllFeatures().find(f => f.properties.OBJECTID === oid);
                    if (feature) {
                        SchoolsModule.zoomToSchool(feature);
                        _resultsListEl.querySelectorAll('.result-item').forEach(r => r.classList.remove('active'));
                        el.classList.add('active');
                    }
                }
            });
        });
        
        const panel = document.getElementById('results-panel');
        if (panel) panel.classList.remove('collapsed');
    }

    /** Clear search and reset results */
    function clearSearch() {
        if (_inputEl) _inputEl.value = '';
        _hideSuggestions();
        if (_resultsListEl) _resultsListEl.innerHTML = `<div class="results-placeholder">Browse schools using search or filters above</div>`;
        const countEl = document.getElementById('result-count');
        if (countEl) countEl.textContent = '';
    }

    // ─────────────────────────────────────────────────────────────────────────
    // INIT
    // ─────────────────────────────────────────────────────────────────────────
    function init() {
        _inputEl = document.getElementById('search-input');
        _suggestionsEl = document.getElementById('search-suggestions');
        _resultsListEl = document.getElementById('results-list');

        if (!_inputEl) return;

        const debouncedHandler = Utils.debounce((q) => {
            _showSuggestions(q);
        }, 200);

        _inputEl.addEventListener('input', (e) => {
            const q = e.target.value;
            debouncedHandler(q);
            EventBus.emit('search:query', { query: q });
        });

        _inputEl.addEventListener('keydown', _handleKeydown);

        _inputEl.addEventListener('focus', (e) => {
            if (e.target.value) _showSuggestions(e.target.value);
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('#search-container')) {
                _hideSuggestions();
            }
        });

        // Clear button
        const clearBtn = document.getElementById('search-clear');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                clearSearch();
                EventBus.emit('search:cleared', {});
            });
        }

        // Listen for school data ready
        EventBus.on('layer:loaded', ({ id, geojson }) => {
            if (id === 'Schools') {
                buildIndex(geojson.features);
            }
        });

        // Show filtered results in panel whenever filter changes
        EventBus.on('schools:filtered', ({ features }) => {
            _showFilteredResults(features);
        });

        clearSearch();
    }

    return { init, search, buildIndex, runSearch, clearSearch };
})();
