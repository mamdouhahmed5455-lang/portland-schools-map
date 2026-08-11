'use strict';

/**
 * legend.js — Professional ArcGIS-style On-Map Legend
 * All 6 layers: Schools, Rail Stops, Rail Lines, Highways, Streams, Districts
 */

const LegendModule = (() => {
    let _map = null;
    let _legendControl = null;
    let _currentColorMode = 'level';
    let _collapsed = false;

    function init(map) {
        _map = map;

        _legendControl = L.control({ position: 'bottomright' });

        _legendControl.onAdd = function () {
            const div = L.DomUtil.create('div', 'info legend gis-legend');
            div.id = 'map-legend-panel';
            L.DomEvent.disableClickPropagation(div);
            L.DomEvent.disableScrollPropagation(div);

            // Header (clickable to collapse)
            const header = L.DomUtil.create('div', 'gis-legend-header', div);
            header.innerHTML = `
                <span class="gis-legend-title">Legend</span>
                <span class="gis-legend-toggle">▾</span>`;
            header.addEventListener('click', () => {
                _collapsed = !_collapsed;
                div.classList.toggle('collapsed', _collapsed);
            });

            // Body
            L.DomUtil.create('div', 'gis-legend-body', div);

            return div;
        };

        _legendControl.addTo(_map);

        EventBus.on('vis:changed', (state) => {
            _currentColorMode = state.color;
            _updateLegend();
        });

        _map.on('moveend', () => { _updateLegend(); });
        EventBus.on('schools:filtered', () => { _updateLegend(); });
        _updateLegend();
    }

    function _getVisibleCategories(mode) {
        if (!_map || typeof SchoolsModule === 'undefined') return null;
        const bounds = _map.getBounds();
        const activeFeatures = SchoolsModule.getActiveFeatures();
        const visibleCats = new Set();
        activeFeatures.forEach(f => {
            const coords = f.geometry?.coordinates;
            if (!coords) return;
            if (bounds.contains(L.latLng(coords[1], coords[0]))) {
                if (mode === 'type')          visibleCats.add(f.properties?.TYPE === 'Public' ? 'Public' : 'Private / Other');
                else if (mode === 'level')    visibleCats.add(f.properties?.LEVEL || 'Unknown');
                else if (mode === 'district') visibleCats.add(f.properties?.DISTRICT || 'No District');
            }
        });
        return visibleCats;
    }

    function _updateLegend() {
        const panel = document.getElementById('map-legend-panel');
        if (!panel) return;
        const body = panel.querySelector('.gis-legend-body');
        if (!body) return;

        const visibleCats = _getVisibleCategories(_currentColorMode);
        let html = '';

        // ── SCHOOLS ─────────────────────────────────────────────────────────
        html += _sectionLabel('Schools');
        if (visibleCats && visibleCats.size === 0) {
            html += `<div class="legend-empty">No schools in view</div>`;
        } else if (_currentColorMode === 'single') {
            html += _schoolRow('#38bdf8', 'All Schools');
        } else if (_currentColorMode === 'type') {
            if (!visibleCats || visibleCats.has('Public'))          html += _schoolRow('#60a5fa', 'Public');
            if (!visibleCats || visibleCats.has('Private / Other')) html += _schoolRow('#fbbf24', 'Private / Other');
        } else if (_currentColorMode === 'level') {
            const levels = [
                ['Elementary',                 '#3b82f6'],
                ['Middle or junior high',      '#f97316'],
                ['High school',                '#ef4444'],
                ['Special education',          '#10b981'],
                ['Skill center or alternative','#a855f7'],
                ['Administration',             '#64748b']
            ];
            levels.forEach(([lvl, color]) => {
                if (!visibleCats || visibleCats.has(lvl)) html += _schoolRow(color, lvl);
            });
        } else if (_currentColorMode === 'district') {
            [['#3b82f6','Reynolds'],['#f97316','Gresham-Barlow'],['#10b981','David Douglas'],
             ['#a855f7','Centennial'],['#eab308','Multnomah ESD'],['#ec4899','Parkrose'],
             ['#06b6d4','Portland'],['#8b5cf6','Archdiocese of Portland'],['#94a3b8','No District']
            ].forEach(d => { if (!visibleCats || visibleCats.has(d[1])) html += _schoolRow(d[0], d[1]); });
        }

        // ── TRANSPORTATION ───────────────────────────────────────────────────
        html += _sectionLabel('Transportation');
        html += _lineRow('#B8821C', 2.5, null,  'Highway / Freeway');
        html += _lineRow('#4a9eda', 2,   null,  'Blue MAX');
        html += _lineRow('#4aaa5a', 2,   null,  'Green MAX');
        html += _lineRow('#d05040', 2,   null,  'Red MAX');
        html += _lineRow('#e5921a', 2,   null,  'Orange MAX');
        html += _pointRow('#b794c8',             'Rail Stop');

        // ── HYDROGRAPHY ─────────────────────────────────────────────────────
        html += _sectionLabel('Hydrography');
        html += _lineRow('#27587d', 1.5, null, 'Streams');

        // ── BOUNDARIES ──────────────────────────────────────────────────────
        html += _sectionLabel('Boundaries');
        html += _lineRow('#8a9ba8', 1.2, '5,4', 'School District');

        body.innerHTML = html;
    }

    // ── HTML builders ────────────────────────────────────────────────────────

    function _sectionLabel(text) {
        return `<div class="legend-section-label">${text}</div>`;
    }

    function _schoolRow(color, label) {
        // Larger 18×18 school building SVG for legibility
        const svg = `<svg width="18" height="18" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2L1 10h3v12h16V10h3L12 2z" fill="${color}" stroke="rgba(0,0,0,0.25)" stroke-width="0.8"/>
            <path d="M10 14h4v8h-4z" fill="${color}" stroke="rgba(0,0,0,0.25)" stroke-width="0.8"/>
            <rect x="5.5" y="12" width="3" height="3" rx="0.5" fill="#fff" opacity="0.9"/>
            <rect x="15.5" y="12" width="3" height="3" rx="0.5" fill="#fff" opacity="0.9"/>
        </svg>`;
        return `<div class="legend-row">
            <div class="legend-icon">${svg}</div>
            <span class="legend-label">${label}</span>
        </div>`;
    }

    function _lineRow(color, weight, dashArray, label) {
        const dash = dashArray ? `stroke-dasharray="${dashArray}"` : '';
        const svg = `<svg width="22" height="8" viewBox="0 0 22 8" xmlns="http://www.w3.org/2000/svg">
            <line x1="1" y1="4" x2="21" y2="4" stroke="${color}" stroke-width="${weight}" ${dash} stroke-linecap="round"/>
        </svg>`;
        return `<div class="legend-row">
            <div class="legend-icon" style="width:22px;">${svg}</div>
            <span class="legend-label">${label}</span>
        </div>`;
    }

    function _pointRow(color, label) {
        const svg = `<svg width="10" height="10" viewBox="0 0 10 10" xmlns="http://www.w3.org/2000/svg">
            <circle cx="5" cy="5" r="4" fill="${color}" stroke="#fff" stroke-width="1.5"/>
        </svg>`;
        return `<div class="legend-row">
            <div class="legend-icon" style="width:22px;justify-content:center;">${svg}</div>
            <span class="legend-label">${label}</span>
        </div>`;
    }

    return { init };
})();
