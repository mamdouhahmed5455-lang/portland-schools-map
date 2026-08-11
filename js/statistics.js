'use strict';

/**
 * statistics.js — Compact statistics panel, updates on filter change.
 * School Infrastructure GIS Dashboard
 */

const StatisticsModule = (() => {

    let _totals   = { schools: 0, highways: 0, railStops: 0, districts: 0 };
    let _levelCounts         = {};
    let _levelCountsFiltered = {};
    let _publicTotal  = 0;
    let _privateTotal = 0;
    let _publicFiltered  = 0;
    let _privateFiltered = 0;
    let _schoolsFiltered = 0;

    function init() {
        EventBus.on('layer:loaded', ({ id, geojson, count }) => {
            switch (id) {
                case 'Schools':
                    _totals.schools = count;
                    _schoolsFiltered = count;
                    _computeLevelBreakdown(geojson.features);
                    _computeTypeBreakdown(geojson.features);
                    break;
                case 'Highways':  _totals.highways  = count; break;
                case 'RailStops': _totals.railStops = count; break;
                case 'Districts': _totals.districts = count; break;
            }
            _renderAll();
        });

        EventBus.on('schools:filtered', ({ features }) => {
            _schoolsFiltered = features.length;
            _computeLevelBreakdown(features, true);
            _computeTypeBreakdown(features, true);
            _renderAll();
        });

        EventBus.on('filter:reset', () => {
            // Reset to totals — will re-trigger via schools:filtered
        });
    }

    function _computeLevelBreakdown(features, filtered = false) {
        const counts = {};
        features.forEach(f => {
            const level = f.properties?.LEVEL || 'Unknown';
            counts[level] = (counts[level] || 0) + 1;
        });
        if (filtered) _levelCountsFiltered = counts;
        else { _levelCounts = counts; _levelCountsFiltered = { ...counts }; }
    }

    function _computeTypeBreakdown(features, filtered = false) {
        let pub = 0, priv = 0;
        features.forEach(f => {
            const t = f.properties?.TYPE || '';
            if (t === 'Public') pub++;
            else if (t === 'Private') priv++;
        });
        if (filtered) { _publicFiltered = pub; _privateFiltered = priv; }
        else { _publicTotal = pub; _privateTotal = priv; _publicFiltered = pub; _privateFiltered = priv; }
    }

    function _renderAll() {
        const lc = _levelCountsFiltered;
        const total = _totals.schools || 1; // avoid division by zero
        
        // 1. Update KPI
        const kpiEl = document.getElementById('kpi-total-schools');
        if (kpiEl) kpiEl.textContent = _schoolsFiltered;

        // 2. Build Dynamic Bar Charts
        const container = document.getElementById('stats-dynamic-content');
        if (container && typeof SCHOOL_LEVEL_COLORS !== 'undefined') {
            let html = '';
            
            // Build bars for School Levels
            Object.keys(SCHOOL_LEVEL_COLORS).forEach(levelName => {
                const count = lc[levelName] || 0;
                if (count === 0 && _schoolsFiltered !== _totals.schools) return; // Hide zeros if filtered
                
                const color = SCHOOL_LEVEL_COLORS[levelName];
                const pct = Math.max(2, (count / total) * 100); // at least 2% to show color
                
                html += `
                <div class="stat-bar-container">
                    <div class="stat-bar-header">
                        <span>${Utils.sanitize(levelName)}</span>
                        <strong>${count}</strong>
                    </div>
                    <div class="stat-bar-bg">
                        <div class="stat-bar-fill" style="width: ${pct}%; background: ${color}"></div>
                    </div>
                </div>`;
            });
            
            // Build bars for School Types (Public/Private)
            html += '<div style="margin: 12px 0 6px 0; border-top: 1px solid var(--border-light); padding-top: 8px;" class="stat-bar-header"><strong>School Type</strong></div>';
            
            const pubPct = Math.max(2, (_publicFiltered / total) * 100);
            html += `
            <div class="stat-bar-container">
                <div class="stat-bar-header"><span>Public</span><strong>${_publicFiltered}</strong></div>
                <div class="stat-bar-bg"><div class="stat-bar-fill" style="width: ${pubPct}%; background: #60a5fa"></div></div>
            </div>`;
            
            const privPct = Math.max(2, (_privateFiltered / total) * 100);
            html += `
            <div class="stat-bar-container">
                <div class="stat-bar-header"><span>Private / Other</span><strong>${_privateFiltered}</strong></div>
                <div class="stat-bar-bg"><div class="stat-bar-fill" style="width: ${privPct}%; background: #fbbf24"></div></div>
            </div>`;

            container.innerHTML = html;
        }

        // 3. Update Result Count Badge
        const badge = document.getElementById('result-count');
        if (badge) {
            badge.textContent = _schoolsFiltered;
            badge.style.display = (_schoolsFiltered === _totals.schools) ? 'none' : 'inline-block';
        }
    }

    function _sumLevels(counts, keywords) {
        let total = 0;
        Object.entries(counts).forEach(([k, v]) => {
            const kl = k.toLowerCase();
            if (keywords.some(kw => kl.includes(kw))) total += v;
        });
        return total;
    }

    function _set(id, value, isFiltered) {
        const el = document.getElementById(id);
        if (!el) return;

        // New compact stats format
        const valEl = el.querySelector?.('.stat-value') || el.querySelector?.('.kpi-value') || el;
        if (valEl) {
            valEl.textContent = value !== undefined ? value : '—';
            if (valEl.classList.contains('stat-value') || valEl.classList.contains('kpi-value')) {
                valEl.classList.toggle('filtered', !!isFiltered);
            }
        }
    }

    function _updateResultCount(count) {
        // Update result count badge
        const el = document.getElementById('result-count');
        if (el) {
            if (_totals.schools > 0 && count === _totals.schools) {
                el.textContent = `${count} total`;
            } else {
                el.textContent = `${count} found`;
            }
        }

        // Update results placeholder if still showing placeholder
        const list = document.getElementById('results-list');
        if (list) {
            const placeholder = list.querySelector('.results-placeholder');
            if (placeholder) {
                placeholder.textContent = `Browse ${count} school${count !== 1 ? 's' : ''} using search or filters above`;
            }
        }
    }

    function getTotals() { return { ..._totals }; }
    function getLevelCounts(filtered = false) {
        return filtered ? { ..._levelCountsFiltered } : { ..._levelCounts };
    }

    return { init, getTotals, getLevelCounts };
})();
