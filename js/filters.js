'use strict';

/**
 * filters.js — Simple explorer filters + optional Advanced Spatial Query
 * School Infrastructure GIS Dashboard
 *
 * Architecture:
 *   FILTER STATE  → which schools to display (Level, District, Type, Search)
 *   VIS STATE     → how to display them (Color, Shape, Size, Label)
 *   These two states are COMPLETELY independent.
 */

const FiltersModule = (() => {

    // ── Master dataset (never mutated) ───────────────────────────────────────
    let _allFeatures  = [];   // ALL 158 schools — never modified
    let _filtered     = [];   // current filtered subset

    // ── Dropdown option lists ────────────────────────────────────────────────
    let _levels    = [];
    let _districts = [];
    let _types     = [];

    // ── Advanced Query state ─────────────────────────────────────────────────
    let _logic         = 'AND';
    let _attrRules     = [];
    let _spatialRules  = [];
    let _ruleIdCounter = 0;

    // ─────────────────────────────────────────────────────────────────────────
    // INIT
    // ─────────────────────────────────────────────────────────────────────────
    function init() {
        // Wire up simple filter buttons
        const applyBtn  = document.getElementById('apply-filters');
        const resetBtn  = document.getElementById('reset-filters');
        const advToggle = document.getElementById('advanced-toggle');
        const applyAdv  = document.getElementById('apply-adv');
        const addAttr   = document.getElementById('add-rule-btn');
        const addSpat   = document.getElementById('add-spatial-btn');
        const logicSel  = document.getElementById('query-logic');

        if (applyBtn)  applyBtn.addEventListener('click', _applySimpleFilters);
        if (resetBtn)  resetBtn.addEventListener('click', reset);
        if (applyAdv)  applyAdv.addEventListener('click', _applyAdvancedQuery);
        if (addAttr)   addAttr.addEventListener('click',  () => { _addAttrRule(); _renderAdvRules(); });
        if (addSpat)   addSpat.addEventListener('click',  () => { _addSpatialRule(); _renderAdvRules(); });
        if (logicSel)  logicSel.addEventListener('change', e => { _logic = e.target.value; });

        // Advanced panel toggle
        if (advToggle) {
            advToggle.addEventListener('click', () => {
                const panel = document.getElementById('advanced-panel');
                if (panel) {
                    const open = panel.classList.toggle('active');
                    advToggle.classList.toggle('active', open);
                    advToggle.textContent = open ? '⊖ Advanced Spatial Query' : '⊕ Advanced Spatial Query';
                }
            });
        }

        // Section collapse toggles
        document.querySelectorAll('.panel-title.collapsible').forEach(title => {
            title.addEventListener('click', () => {
                const targetId = title.dataset.target;
                const target = document.getElementById(targetId);
                if (!target) return;
                const collapsed = target.classList.toggle('section-collapsed');
                title.classList.toggle('collapsed', collapsed);
            });
        });

        // Wire up Visualization controls (completely separate from query)
        _initVisControlHandlers();

        // Listen for school data
        EventBus.on('layer:loaded', ({ id, geojson }) => {
            if (id !== 'Schools') return;

            // Store master dataset
            _allFeatures = geojson.features;
            _filtered    = [..._allFeatures];

            // Populate dynamic dropdowns from actual GeoJSON data
            _levels    = Utils.getUniqueValues(_allFeatures, 'LEVEL');
            _districts = Utils.getUniqueValues(_allFeatures, 'DISTRICT')
                             .map(d => d.trim())
                             .filter(Boolean)
                             .sort();
            _types     = Utils.getUniqueValues(_allFeatures, 'TYPE');

            _populateSelects();
            _initVisControlHandlers();
            _buildLegend(_allFeatures);
            // Populate results panel with initial count
            _updateResultsPanel(_allFeatures);
        });

        // Rebuild legend when vis mode changes
        EventBus.on('vis:changed', () => _buildLegend(_filtered));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // VISUALIZATION CONTROLS HANDLERS (SEPARATE FROM QUERY)
    // ─────────────────────────────────────────────────────────────────────────
    function _initVisControlHandlers() {
        _bindVisButtonGroup('vis-represent-group', val => SchoolsModule.setVisRepresent(val));
        _bindVisButtonGroup('vis-color-group',     val => SchoolsModule.setVisColor(val));
        _bindVisButtonGroup('vis-size-group',      val => {
            SchoolsModule.setVisSize(val);
            // Show/hide the "No numeric attribute" note
            _updateSizeSubNote(val);
        });
        _bindVisButtonGroup('vis-label-group',     val => SchoolsModule.setVisLabel(val));
    }

    /** Show the "(No numeric attribute available)" note ONLY when Size By = Attribute */
    function _updateSizeSubNote(sizeVal) {
        const noteEl = document.querySelector('#visualization-control-section .vis-sub-note');
        if (noteEl) {
            noteEl.style.display = (sizeVal === 'attribute') ? 'block' : 'none';
        }
    }

    function _bindVisButtonGroup(groupId, callback) {
        const group = document.getElementById(groupId);
        if (!group) return;
        group.querySelectorAll('.vis-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (btn.classList.contains('disabled') || btn.disabled) return;
                group.querySelectorAll('.vis-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                callback(btn.dataset.value);
            });
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // POPULATE DROPDOWNS (dynamically from GeoJSON)
    // ─────────────────────────────────────────────────────────────────────────
    function _populateSelects() {
        _fillSelect('filter-level',    _levels,    'All Levels');
        _fillSelect('filter-district', _districts, 'All Districts');
        _fillSelect('filter-type',     _types,     'All Types');
    }

    function _fillSelect(id, values, placeholder) {
        const el = document.getElementById(id);
        if (!el) return;
        el.innerHTML = `<option value="all">${placeholder}</option>` +
            values.map(v => `<option value="${Utils.sanitize(v)}">${Utils.sanitize(v)}</option>`).join('');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SIMPLE FILTERS (School Level + District + Type + Search text)
    // ─────────────────────────────────────────────────────────────────────────
    function _applySimpleFilters() {
        const level    = document.getElementById('filter-level')?.value    || 'all';
        const district = document.getElementById('filter-district')?.value || 'all';
        const type     = document.getElementById('filter-type')?.value     || 'all';
        const searchQ  = (document.getElementById('search-input')?.value   || '').trim().toLowerCase();

        const results = _allFeatures.filter(f => {
            const p = f.properties || {};

            // Level filter
            if (level !== 'all') {
                const featureLevel = (p.LEVEL || '').trim();
                if (featureLevel !== level) return false;
            }

            // District filter (handle blank as "No District")
            if (district !== 'all') {
                const featureDistrict = (p.DISTRICT || '').trim();
                if (featureDistrict !== district) return false;
            }

            // Type filter
            if (type !== 'all') {
                const featureType = (p.TYPE || '').trim();
                if (featureType !== type) return false;
            }

            // Search text (case-insensitive partial match on NAME, DISTRICT, CITY)
            if (searchQ) {
                const name     = (p.NAME     || '').toLowerCase();
                const distStr  = (p.DISTRICT || '').toLowerCase();
                const city     = (p.CITY     || '').toLowerCase();
                if (!name.includes(searchQ) && !distStr.includes(searchQ) && !city.includes(searchQ)) {
                    return false;
                }
            }

            return true;
        });

        _emit(results);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // ADVANCED QUERY (Attribute + Spatial via Turf.js)
    // ─────────────────────────────────────────────────────────────────────────
    function _addAttrRule() {
        const id = _ruleIdCounter++;
        _attrRules.push({ id, field: 'LEVEL', operator: 'equals', value: _levels[0] || '' });
    }

    function _addSpatialRule() {
        const id = _ruleIdCounter++;
        _spatialRules.push({ id, type: 'distance', layer: 'RailStops', distance: 500 });
    }

    function _renderAdvRules() {
        const attrEl = document.getElementById('query-rules-container');
        const spatEl = document.getElementById('spatial-rules-container');

        if (attrEl) {
            attrEl.innerHTML = _attrRules.map(r => `
                <div class="query-rule">
                    <div class="query-rule-header">
                        <span class="query-rule-type rule-type-attr">Attribute</span>
                        <button class="remove-rule-btn" onclick="FiltersModule.removeRule('attr', ${r.id})">✕</button>
                    </div>
                    <select class="query-rule-select" onchange="FiltersModule.updateRule('attr', ${r.id}, 'field', this.value)">
                        <option value="LEVEL"    ${r.field === 'LEVEL'    ? 'selected' : ''}>School Level</option>
                        <option value="DISTRICT" ${r.field === 'DISTRICT' ? 'selected' : ''}>District</option>
                        <option value="TYPE"     ${r.field === 'TYPE'     ? 'selected' : ''}>School Type</option>
                    </select>
                    <select class="query-rule-select" onchange="FiltersModule.updateRule('attr', ${r.id}, 'operator', this.value)">
                        <option value="equals"     ${r.operator === 'equals'     ? 'selected' : ''}>Equals</option>
                        <option value="not_equals" ${r.operator === 'not_equals' ? 'selected' : ''}>Does not equal</option>
                    </select>
                    <select class="query-rule-select" onchange="FiltersModule.updateRule('attr', ${r.id}, 'value', this.value)">
                        ${_valueOptions(r.field, r.value)}
                    </select>
                </div>
            `).join('');
        }

        if (spatEl) {
            spatEl.innerHTML = _spatialRules.map(r => {
                const isDistrict = r.type === 'inside_district';
                return `
                <div class="query-rule">
                    <div class="query-rule-header">
                        <span class="query-rule-type rule-type-spat">Spatial</span>
                        <button class="remove-rule-btn" onclick="FiltersModule.removeRule('spat', ${r.id})">✕</button>
                    </div>
                    <select class="query-rule-select" onchange="FiltersModule.updateRule('spat', ${r.id}, 'type', this.value)">
                        <option value="distance"        ${!isDistrict ? 'selected' : ''}>Within distance of</option>
                        <option value="inside_district" ${isDistrict  ? 'selected' : ''}>Inside district polygon</option>
                    </select>
                    ${!isDistrict ? `
                        <div style="display:flex;gap:4px;margin-top:4px;">
                            <input type="number" class="query-rule-select" style="width:45%;" value="${r.distance}"
                                onchange="FiltersModule.updateRule('spat', ${r.id}, 'distance', this.value)"
                                placeholder="Meters">
                            <select class="query-rule-select" style="width:55%;"
                                onchange="FiltersModule.updateRule('spat', ${r.id}, 'layer', this.value)">
                                <option value="RailStops" ${r.layer === 'RailStops' ? 'selected' : ''}>Rail Stops</option>
                                <option value="Highways"  ${r.layer === 'Highways'  ? 'selected' : ''}>Highways</option>
                                <option value="RailLines" ${r.layer === 'RailLines' ? 'selected' : ''}>Rail Lines</option>
                            </select>
                        </div>
                    ` : `
                        <select class="query-rule-select" style="margin-top:4px;"
                            onchange="FiltersModule.updateRule('spat', ${r.id}, 'district', this.value)">
                            ${_districts.map(d => `<option value="${d}" ${r.district === d ? 'selected' : ''}>${d}</option>`).join('')}
                        </select>
                    `}
                </div>`;
            }).join('');
        }
    }

    function _valueOptions(field, sel) {
        let opts = [];
        if (field === 'LEVEL')         opts = _levels;
        else if (field === 'DISTRICT') opts = _districts;
        else if (field === 'TYPE')     opts = _types;
        return opts.map(o => `<option value="${o}" ${o === sel ? 'selected' : ''}>${o}</option>`).join('');
    }

    function updateRule(type, id, key, value) {
        const arr = type === 'attr' ? _attrRules : _spatialRules;
        const r = arr.find(x => x.id === id);
        if (r) {
            r[key] = value;
            if (type === 'attr' && key === 'field') {
                r.value = (r.field === 'LEVEL' ? _levels[0] : r.field === 'DISTRICT' ? _districts[0] : _types[0]) || '';
            }
        }
        _renderAdvRules();
    }

    function removeRule(type, id) {
        if (type === 'attr') _attrRules = _attrRules.filter(r => r.id !== id);
        else _spatialRules = _spatialRules.filter(r => r.id !== id);
        _renderAdvRules();
    }

    function _applyAdvancedQuery() {
        if (_attrRules.length === 0 && _spatialRules.length === 0) {
            reset();
            return;
        }

        const btn = document.getElementById('apply-adv');
        if (btn) btn.textContent = 'Calculating…';

        setTimeout(() => {
            const results = _allFeatures.filter(f => {
                const attrR = _attrRules.map(rule => {
                    const fv = (f.properties[rule.field] || '').toString().trim();
                    return rule.operator === 'equals' ? fv === rule.value : fv !== rule.value;
                });

                const spatR = _spatialRules.map(rule => {
                    if (typeof turf === 'undefined') return true;

                    if (rule.type === 'inside_district') {
                        const dg = LayersModule.getGeoJSON('Districts');
                        if (!dg) return false;
                        const poly = dg.features.find(df => (df.properties?.DISTNAME || '').trim() === rule.district);
                        return poly ? turf.booleanPointInPolygon(f, poly) : false;
                    }

                    if (rule.type === 'distance') {
                        const tg = LayersModule.getGeoJSON(rule.layer);
                        if (!tg) return false;
                        const dist = parseFloat(rule.distance) || 500;
                        return tg.features.some(tf => {
                            try {
                                if (tf.geometry.type === 'Point')
                                    return turf.distance(f, tf, { units: 'meters' }) <= dist;
                                else
                                    return turf.pointToLineDistance(f, tf, { units: 'meters' }) <= dist;
                            } catch { return false; }
                        });
                    }
                    return true;
                });

                const all = [...attrR, ...spatR];
                return _logic === 'AND' ? all.every(Boolean) : all.some(Boolean);
            });

            if (btn) btn.textContent = 'Run Query';
            _emit(results);
        }, 50);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // EMIT FILTER RESULTS
    // Single source of truth: always emit from here.
    // Schools module handles show/hide of markers.
    // Statistics module listens to 'schools:filtered' event.
    // ─────────────────────────────────────────────────────────────────────────
    function _emit(features) {
        _filtered = features;

        // Tell SchoolsModule which features to display
        SchoolsModule.applyFilter(features);

        // Rebuild legend with filtered counts
        _buildLegend(features);
        
        // Update the dynamic results panel
        _updateResultsPanel(features);

        // Notify statistics + results panel
        EventBus.emit('schools:filtered', { features });
    }
    
    function _updateResultsPanel(features) {
        const container = document.getElementById('results-list');
        const badge = document.getElementById('result-count');
        if (!container) return;
        
        const count = features.length;
        if (badge) badge.textContent = count;
        
        const level = document.getElementById('filter-level')?.value || 'all';
        const district = document.getElementById('filter-district')?.value || 'all';
        const type = document.getElementById('filter-type')?.value || 'all';
        const searchQ = (document.getElementById('search-input')?.value || '').trim();
        
        const levelText = level === 'all' ? 'All Levels' : level;
        const distText = district === 'all' ? 'All Districts' : district;
        const typeText = type === 'all' ? 'All Types' : type;
        
        let tagsHtml = `
            <span class="results-tag ${level !== 'all' ? 'active' : ''}">${Utils.sanitize(levelText)}</span>
            <span class="results-tag ${district !== 'all' ? 'active' : ''}">${Utils.sanitize(distText)}</span>
            <span class="results-tag ${type !== 'all' ? 'active' : ''}">${Utils.sanitize(typeText)}</span>
        `;
        
        if (searchQ) {
            tagsHtml += `<span class="results-tag active">"${Utils.sanitize(searchQ)}"</span>`;
        }
        
        container.innerHTML = `
            <div class="results-summary">
                <div class="results-summary-label">FILTER RESULTS</div>
                <div class="results-summary-count">${count} <span style="font-size:12px;color:var(--text-secondary);font-weight:500;">Schools Found</span></div>
                <div class="results-summary-tags">
                    ${tagsHtml}
                </div>
            </div>
        `;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // RESET — restores all 158 schools, clears all filter state
    // Does NOT change map center or zoom.
    // Does NOT reset visualization controls.
    // ─────────────────────────────────────────────────────────────────────────
    function reset() {
        // Reset simple selects
        ['filter-level', 'filter-district', 'filter-type'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = 'all';
        });

        // Clear search box
        const searchEl = document.getElementById('search-input');
        if (searchEl) searchEl.value = '';
        SearchModule.clearSearch();

        // Reset advanced
        _attrRules    = [];
        _spatialRules = [];
        _renderAdvRules();
        const logicEl = document.getElementById('query-logic');
        if (logicEl) logicEl.value = 'AND';
        _logic = 'AND';

        // Restore all schools
        _emit(_allFeatures);
        EventBus.emit('filter:reset', {});
    }

    // ─────────────────────────────────────────────────────────────────────────
    // LEGEND — dynamically reflects current vis mode + filtered feature counts
    // ─────────────────────────────────────────────────────────────────────────
    function _buildLegend(features) {
        const container = document.getElementById('legend-schools');
        if (!container) return;

        const featuresForLegend = features || _filtered;
        const visState = SchoolsModule.getVisState
            ? SchoolsModule.getVisState()
            : { color: 'level', represent: 'single' };
        const mode = visState.color;

        let items = [];

        if (mode === 'single') {
            items = [{ color: '#38bdf8', label: 'Schools', shape: 'circle', count: featuresForLegend.length }];

        } else if (mode === 'type') {
            items = [
                { color: '#60a5fa', label: 'Public', shape: 'circle',
                  count: featuresForLegend.filter(f => f.properties?.TYPE === 'Public').length },
                { color: '#fbbf24', label: 'Private', shape: 'diamond',
                  count: featuresForLegend.filter(f => f.properties?.TYPE === 'Private').length }
            ].filter(item => item.count > 0);

        } else if (mode === 'district') {
            items = Object.keys(DISTRICT_COLORS).map(districtName => {
                const count = featuresForLegend.filter(f => {
                    const d = (f.properties?.DISTRICT || '').trim();
                    if (districtName === 'No District') return d === '';
                    return d === districtName;
                }).length;
                return { label: districtName, color: DISTRICT_COLORS[districtName], shape: 'circle', count };
            }).filter(item => item.count > 0);

        } else {
            // 'level' — All 12 exact categories, no collapsing to "Other"
            items = Object.keys(SCHOOL_LEVEL_COLORS).map(levelName => {
                const count = featuresForLegend.filter(f =>
                    (f.properties?.LEVEL || '').trim() === levelName
                ).length;
                const shape = SCHOOL_LEVEL_SYMBOLS[levelName] || 'circle';
                return { label: levelName, color: SCHOOL_LEVEL_COLORS[levelName], shape, count };
            }).filter(item => item.count > 0);
        }

        const SZ = 12;
        container.innerHTML = items.map(({ color, label, shape, count }) => {
            const svg = SchoolsModule.renderShapeSvg
                ? SchoolsModule.renderShapeSvg(shape, color, SZ, false)
                : `<span class="legend-dot" style="background:${color}"></span>`;
            return `<div class="legend-item">
                <span class="legend-symbol" style="display:flex;align-items:center;">${svg}</span>
                <span class="legend-label">${Utils.sanitize(label)}</span>
                <span class="legend-count">${count}</span>
            </div>`;
        }).join('');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // PUBLIC API
    // ─────────────────────────────────────────────────────────────────────────
    return {
        init,
        reset,
        updateRule,
        removeRule,
        getFiltered: () => [..._filtered],
        getAll:      () => [..._allFeatures]
    };
})();
