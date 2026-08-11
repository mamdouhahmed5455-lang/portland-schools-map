'use strict';

/**
 * app.js — Main entry point and module orchestrator
 * School Infrastructure GIS Dashboard
 * Initializes all modules in correct order and manages loading state.
 */

(async () => {

    // ─────────────────────────────────────────────────────────────────────────
    // LOADING STATE
    // ─────────────────────────────────────────────────────────────────────────
    const loadingOverlay = document.getElementById('loading-overlay');
    const loadingMsg     = document.getElementById('loading-message');
    const loadingBar     = document.getElementById('loading-bar-fill');

    function setLoadingProgress(pct, msg) {
        if (loadingBar) loadingBar.style.width = `${pct}%`;
        if (loadingMsg) loadingMsg.textContent = msg;
    }

    function hideLoading() {
        if (loadingOverlay) {
            loadingOverlay.classList.add('hidden');
            setTimeout(() => { loadingOverlay.style.display = 'none'; }, 600);
        }
    }

    // Check if running via file:// protocol
    if (window.location.protocol === 'file:') {
        console.warn('Running via file:// protocol. If data fails to load, use a local HTTP server (see start.bat).');
    }

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 1 — Initialize the map
    // ─────────────────────────────────────────────────────────────────────────
    setLoadingProgress(5, 'Initializing map...');
    MapModule.init();

    // Subscribe to zoom for visualization updates
    EventBus.on('zoom:change', (zoom) => {
        Visualization.onZoomChange(zoom);
        LayersModule.refreshStyles(zoom);
    });

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 2 — Initialize UI modules
    // ─────────────────────────────────────────────────────────────────────────
    setLoadingProgress(10, 'Building UI...');
    StatisticsModule.init();
    SearchModule.init();
    FiltersModule.init();
    LegendModule.init(MapModule.getMap());

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 3 — Layer loading progress tracking
    // ─────────────────────────────────────────────────────────────────────────
    const totalLayers = 6;
    let loadedCount = 0;
    const layerProgress = { Districts: 0, Streams: 0, Highways: 0, RailLines: 0, RailStops: 0, Schools: 0 };
    const layerNames    = { Districts: 'School Districts', Streams: 'Streams', Highways: 'Highways',
                            RailLines: 'Rail Lines', RailStops: 'Rail Stops', Schools: 'Schools' };

    EventBus.on('layer:loaded', ({ id }) => {
        loadedCount++;
        layerProgress[id] = 1;
        const pct = 10 + (loadedCount / totalLayers) * 80;
        setLoadingProgress(pct, `Loaded: ${layerNames[id] || id}…`);

        // When Schools layer is loaded, hand off to SchoolsModule
        if (id === 'Schools') {
            const geojson = LayersModule.getGeoJSON('Schools');
            if (geojson) {
                setLoadingProgress(90, 'Building school markers...');
                SchoolsModule.init(geojson);
            }
        }

        // When all layers done
        if (loadedCount >= totalLayers) {
            setLoadingProgress(100, 'Ready!');
            setTimeout(hideLoading, 500);
            EventBus.emit('app:ready', {});
        }
    });

    EventBus.on('layer:error', ({ id, error }) => {
        loadedCount++;
        console.error(`Layer ${id} error:`, error);
        Utils.showNotification(`Unable to load: ${layerNames[id] || id}`, 'error', 6000);
        if (loadedCount >= totalLayers) {
            setLoadingProgress(100, 'Ready (some layers failed)');
            setTimeout(hideLoading, 500);
        }
    });

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 4 — Wire up cross-module events
    // ─────────────────────────────────────────────────────────────────────────
    EventBus.on('school:selected', ({ feature }) => {
        const name = feature.properties?.NAME || 'Unknown';
        Utils.showNotification(`Selected: ${name}`, 'info', 2000);
    });

    EventBus.on('app:ready', () => {
        console.log('✅ School Infrastructure GIS Dashboard loaded successfully');
        const statusEl = document.getElementById('app-status');
        if (statusEl) statusEl.textContent = 'All layers loaded';

        // ── Cinematic Opening Animation ──
        const schoolFeatures = SchoolsModule.getAllFeatures ? SchoolsModule.getAllFeatures() : [];
        if (schoolFeatures.length > 0) {
            // AnimationModule initializes itself and will fall back to fitBounds if already played
            if (window.AnimationModule) {
                AnimationModule.init(MapModule.getMap());
                AnimationModule.playOpeningSequence(schoolFeatures);
            } else {
                MapModule.fitToFeatures(schoolFeatures);
            }
        }

        // Populate layer control checkboxes
        _buildLayerControl();
    });

    // ─────────────────────────────────────────────────────────────────────────
    // STEP 5 — Load all layers
    // ─────────────────────────────────────────────────────────────────────────
    setLoadingProgress(15, 'Loading GIS data...');
    try {
        await LayersModule.loadAll();
    } catch (err) {
        console.error('Critical layer load failure:', err);
        Utils.showNotification('Failed to load GIS data. Please ensure you are running from a local web server.', 'error', 10000);
        setLoadingProgress(100, 'Error loading data');
        setTimeout(hideLoading, 1000);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // EXPORT BUTTON
    // ─────────────────────────────────────────────────────────────────────────
    const exportCsvBtn = document.getElementById('export-csv');
    if (exportCsvBtn) {
        exportCsvBtn.addEventListener('click', () => {
            const features = SchoolsModule.getActiveFeatures();
            if (!features.length) {
                Utils.showNotification('No schools to export', 'warning');
                return;
            }
            const allKeys = new Set();
            features.forEach(f => Object.keys(f.properties || {}).forEach(k => allKeys.add(k)));
            const keys = Array.from(allKeys);
            const rows = [
                keys.join(','),
                ...features.map(f => keys.map(k => {
                    const v = f.properties?.[k] ?? '';
                    return `"${String(v).replace(/"/g, '""')}"`;
                }).join(','))
            ];
            const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = 'schools_export.csv'; a.click();
            URL.revokeObjectURL(url);
            Utils.showNotification(`Exported ${features.length} schools`, 'success');
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // RESET ALL BUTTON
    // ─────────────────────────────────────────────────────────────────────────
    const resetAllBtn = document.getElementById('reset-all');
    if (resetAllBtn) {
        resetAllBtn.addEventListener('click', () => {
            FiltersModule.reset();
            Utils.showNotification('Reset complete', 'info', 1500);
        });
    }

    const resetViewBtn = document.getElementById('reset-view');
    if (resetViewBtn) {
        resetViewBtn.addEventListener('click', () => MapModule.resetView());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SIDEBAR TOGGLE
    // ─────────────────────────────────────────────────────────────────────────
    const sidebarToggle = document.getElementById('sidebar-toggle');
    if (sidebarToggle) {
        sidebarToggle.addEventListener('click', () => {
            const app = document.getElementById('app');
            if (app) {
                const collapsed = app.classList.toggle('sidebar-collapsed');
                sidebarToggle.textContent = collapsed ? '›' : '‹';
                setTimeout(() => MapModule.getMap()?.invalidateSize(), 200);
            }
        });
    }

    // ─────────────────────────────────────────────────────────────────────────
    // SEARCH ENTER KEY — run full search
    // ─────────────────────────────────────────────────────────────────────────
    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                SearchModule.runSearch(e.target.value);
            }
        });
    }
    // ─────────────────────────────────────────────────────────────────────────
    // LAYER CONTROL — builds checkboxes for each loaded layer
    // ─────────────────────────────────────────────────────────────────────────
    function _buildLayerControl() {
        const container = document.getElementById('layer-control-list');
        if (!container) return;

        const registry = LayersModule.getAllLayers();
        const displayOrder = ['Schools', 'RailStops', 'RailLines', 'Highways', 'Streams', 'Districts'];
        const icons = {
            Schools:   '📚', RailStops: '🚉', RailLines: '🚆',
            Highways:  '🛣',  Streams:   '〰', Districts: '🏫'
        };
        const labels = {
            Schools: 'Schools', RailStops: 'Rail Stops', RailLines: 'Light Rail Lines',
            Highways: 'Highways', Streams: 'Streams', Districts: 'School Districts'
        };

        container.innerHTML = displayOrder.map(id => {
            const entry = registry[id];
            if (!entry) return '';
            const count = entry.count || 0;
            const hasError = entry.error;
            return `<div class="layer-item">
                <input type="checkbox" class="layer-checkbox" id="layer-chk-${id}"
                    ${!hasError ? 'checked' : ''} ${hasError ? 'disabled' : ''}
                    data-layer-id="${id}">
                <label for="layer-chk-${id}" class="layer-name">
                    ${icons[id] || ''} ${labels[id] || id}
                </label>
                <span class="layer-count">${hasError ? '⚠' : count}</span>
            </div>`;
        }).join('');

        // Bind checkbox events
        container.querySelectorAll('.layer-checkbox').forEach(chk => {
            chk.addEventListener('change', () => {
                LayersModule.setVisibility(chk.dataset.layerId, chk.checked);
            });
        });
    }

})();
